import Capa from '@/components/Capa';
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { ChevronDown, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useAsyncData } from '@/hooks/useAsyncData';
import {
  deleteEpisode,
  explicarError,
  guardarEpisodioNuevo,
  fetchAppSettings,
  updateEpisode,
  upsertAppSetting,
} from '@/lib/admin';
import { formatDate } from '@/lib/format';
import { avisar } from '@/lib/animaciones';
import { SPECIAL_TAG_LABELS, SPECIAL_TAG_STYLES, olvidarCalendario } from '@/lib/catalog';
import type { Episode, EpisodeRole, SpecialTag } from '@/lib/types';

type AdminEpisodeEditorProps = {
  show: { id: number; title: string };
  episodes: Episode[];
  /** Episodio añadido o cambiado: se ve al momento, sin volver a cargar la ficha. */
  onEpisodio: (episodio: Episode) => void;
  onBorrado: (episodioId: number) => void;
  openAddSignal?: number;
  /** Lo que va debajo de la última temporada. */
  children?: ReactNode;
};

type SeasonNoteMap = Record<string, string>;
type SeasonHeaderMap = Record<string, string>;
type SeasonNotePosition = 'before' | 'after';
type SeasonNotePositionMap = Record<string, SeasonNotePosition>;

type SpainPremiereEntry = {
  id: number;
  title: string;
  poster_url?: string | null;
  season?: number | null;
  platform?: string | null;
};

type SpainPremieresMap = Record<string, SpainPremiereEntry[]>;

type SpainPremiereMatch = {
  dateIso: string;
  indexInDay: number;
  entry: SpainPremiereEntry;
};

const SEASON_NOTES_KEY = 'season_notes';
const SEASON_HEADERS_KEY = 'season_headers';
const SEASON_NOTE_POSITIONS_KEY = 'season_note_positions';
const SPAIN_PREMIERES_KEY = 'spain_premieres';

const ROLE_OPTIONS: { value: EpisodeRole; label: string; badgeClass?: string }[] = [
  { value: 'regular', label: 'Emisión normal' },
  {
    value: 'series_premiere',
    label: 'Estreno de serie',
    badgeClass: 'bg-sky-100 text-sky-800 dark:bg-sky-900/60 dark:text-sky-100',
  },
  {
    value: 'season_premiere',
    label: 'Estreno de temporada',
    badgeClass: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-100',
  },
  {
    value: 'mid_season_finale',
    label: 'Final de mitad de temporada',
    badgeClass: 'bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-100',
  },
  {
    value: 'season_finale',
    label: 'Final de temporada',
    badgeClass: 'bg-rose-100 text-rose-800 dark:bg-rose-900/60 dark:text-rose-100',
  },
];

const SPECIAL_TAG_OPTIONS: { value: '' | NonNullable<SpecialTag>; label: string }[] = [
  { value: '', label: 'Normal' },
  { value: 'crossover', label: 'Crossover' },
  { value: 'halloween', label: 'Halloween' },
  { value: 'christmas', label: 'Navidad' },
  { value: 'special', label: 'Especial' },
];

const inputClass =
  'w-full rounded-xl border border-slate-200 bg-pastel-cream px-3 py-2 text-sm text-slate-900 focus:border-pastel-accent focus:outline-none focus:ring-2 focus:ring-pastel-accent/30 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100';

const BOTON_ANADIR =
  'inline-flex items-center gap-1.5 rounded-xl border border-dashed border-pastel-mauveDot px-3.5 py-2 text-xs font-bold text-pastel-mauveInk transition hover:bg-pastel-mauve/50 dark:border-pastel-mauveDot/40 dark:text-pastel-mauveInkDark dark:hover:bg-pastel-mauveDark';

function parseJsonMap<T extends Record<string, any>>(raw: string | undefined | null): T {
  if (!raw) return {} as T;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as T) : ({} as T);
  } catch {
    return {} as T;
  }
}

export default function AdminEpisodeEditor({
  show,
  episodes,
  onEpisodio,
  onBorrado,
  openAddSignal = 0,
  children,
}: AdminEpisodeEditorProps) {
  const settingsState = useAsyncData(() => fetchAppSettings(), [show.id]);

  const seasonNotes = useMemo(
    () => parseJsonMap<SeasonNoteMap>(settingsState.data?.[SEASON_NOTES_KEY]),
    [settingsState.data],
  );
  const seasonHeaders = useMemo(
    () => parseJsonMap<SeasonHeaderMap>(settingsState.data?.[SEASON_HEADERS_KEY]),
    [settingsState.data],
  );
  const seasonNotePositions = useMemo(
    () => parseJsonMap<SeasonNotePositionMap>(settingsState.data?.[SEASON_NOTE_POSITIONS_KEY]),
    [settingsState.data],
  );
  const spainPremieres = useMemo(
    () => parseJsonMap<SpainPremieresMap>(settingsState.data?.[SPAIN_PREMIERES_KEY]),
    [settingsState.data],
  );

  const seasons = useMemo(() => {
    const grouped = new Map<number, Episode[]>();
    for (const episode of episodes) {
      const list = grouped.get(episode.season) ?? [];
      list.push(episode);
      grouped.set(episode.season, list);
    }
    return [...grouped.entries()].sort(([a], [b]) => a - b);
  }, [episodes]);

  const premiereMatchesBySeason = useMemo(() => {
    const map = new Map<number, SpainPremiereMatch[]>();
    const entries = Object.entries(spainPremieres).sort(([a], [b]) => a.localeCompare(b));
    for (const [dateIso, list] of entries) {
      (list ?? []).forEach((entry, indexInDay) => {
        if (Number(entry.id) === Number(show.id)) {
          const sNum = entry.season && entry.season > 0 ? Number(entry.season) : 1;
          const arr = map.get(sNum) ?? [];
          arr.push({ dateIso, indexInDay, entry });
          map.set(sNum, arr);
        }
      });
    }
    return map;
  }, [spainPremieres, show.id]);

  const [openSeason, setOpenSeason] = useState<number | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [airdate, setAirdate] = useState('');
  const [runtime, setRuntime] = useState('');
  const [role, setRole] = useState<EpisodeRole>('regular');
  const [specialTag, setSpecialTag] = useState<'' | NonNullable<SpecialTag>>('');

  // Edición de temporada
  const [editingSeasonNum, setEditingSeasonNum] = useState<number | null>(null);
  const [seasonHeaderText, setSeasonHeaderText] = useState('');
  const [seasonMessage, setSeasonMessage] = useState('');
  const [notePosition, setNotePosition] = useState<SeasonNotePosition>('after');
  const [esPremiereDate, setEsPremiereDate] = useState('');
  const [esPlatform, setEsPlatform] = useState('');
  const [savingSeason, setSavingSeason] = useState(false);

  // Modal/panel superior de Añadir episodio (a cualquier temporada, con o sin fecha)
  const [showAddModal, setShowAddModal] = useState(false);
  const [newSeason, setNewSeason] = useState('1');
  const [newEpNumber, setNewEpNumber] = useState('1');
  const [newEpName, setNewEpName] = useState('');
  const [newEpAirdate, setNewEpAirdate] = useState('');
  const [newEpRuntime, setNewEpRuntime] = useState('');
  const [newEpRole, setNewEpRole] = useState<EpisodeRole>('regular');
  const [newEpSpecialTag, setNewEpSpecialTag] = useState<'' | NonNullable<SpecialTag>>('');

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ultimaTemporada = seasons.length > 0 ? seasons[seasons.length - 1][0] : 0;
  const siguienteNumero = (temporada: number) =>
    Math.max(0, ...(seasons.find(([s]) => s === temporada)?.[1] ?? []).map((ep) => Number(ep.number) || 0)) + 1;
  // El número de episodio se propone solo hasta que se escribe otro a mano.
  const [numeroTocado, setNumeroTocado] = useState(false);

  const openAddEpisodeModal = (presetSeason?: number) => {
    const defaultSeason = presetSeason ?? Math.max(1, ultimaTemporada);
    const nextEpNum = siguienteNumero(defaultSeason);
    setNumeroTocado(false);

    setEditingId(null);
    setEditingSeasonNum(null);
    setError(null);
    setNewSeason(String(defaultSeason));
    setNewEpNumber(String(nextEpNum));
    setNewEpName('');
    setNewEpAirdate('');
    setNewEpRuntime('');
    setNewEpRole('regular');
    setNewEpSpecialTag('');
    setShowAddModal(true);
  };

  useEffect(() => {
    if (openAddSignal > 0) {
      openAddEpisodeModal();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openAddSignal]);

  const startEdit = (episode: Episode) => {
    setEditingId(episode.tvmaze_episode_id);
    setEditingSeasonNum(null);
    setName(episode.name ?? '');
    setAirdate(episode.airdate ?? '');
    setRuntime(episode.runtime?.toString() ?? '');
    setRole(episode.role_override ?? 'regular');
    setSpecialTag(episode.special_tag ?? '');
    setError(null);
  };

  const openSeasonEditor = (seasonNum: number, episodeCount: number) => {
    setOpenSeason(seasonNum);
    setEditingId(null);
    setEditingSeasonNum(seasonNum);
    setError(null);

    const key = `${show.id}-${seasonNum}`;
    const defaultHeader = `Temporada ${seasonNum} · ${episodeCount} episodios`;
    setSeasonHeaderText(seasonHeaders[key] ?? defaultHeader);
    setSeasonMessage(seasonNotes[key] ?? '');
    setNotePosition(seasonNotePositions[key] === 'before' ? 'before' : 'after');

    const firstPremiere = (premiereMatchesBySeason.get(seasonNum) ?? [])[0];
    setEsPremiereDate(firstPremiere?.dateIso ?? '');
    setEsPlatform(firstPremiere?.entry.platform ?? '');
  };

  const handleSaveSeason = async (event: FormEvent, seasonNum: number, episodeCount: number) => {
    event.preventDefault();
    setSavingSeason(true);
    setError(null);
    try {
      const key = `${show.id}-${seasonNum}`;
      const defaultHeader = `Temporada ${seasonNum} · ${episodeCount} episodios`;

      const nextHeaders: SeasonHeaderMap = { ...seasonHeaders };
      const trimmedHeader = seasonHeaderText.trim();
      if (trimmedHeader && trimmedHeader !== defaultHeader) {
        nextHeaders[key] = trimmedHeader;
      } else {
        delete nextHeaders[key];
      }
      await upsertAppSetting(SEASON_HEADERS_KEY, JSON.stringify(nextHeaders));

      const nextNotes: SeasonNoteMap = { ...seasonNotes };
      const trimmedNote = seasonMessage.trim();
      if (trimmedNote) nextNotes[key] = trimmedNote;
      else delete nextNotes[key];
      await upsertAppSetting(SEASON_NOTES_KEY, JSON.stringify(nextNotes));

      const nextPositions: SeasonNotePositionMap = { ...seasonNotePositions };
      if (trimmedNote) nextPositions[key] = notePosition;
      else delete nextPositions[key];
      await upsertAppSetting(SEASON_NOTE_POSITIONS_KEY, JSON.stringify(nextPositions));

      const nextPremieres: SpainPremieresMap = {};
      for (const [dKey, list] of Object.entries(spainPremieres)) {
        const filtered = (list ?? []).filter(
          (item) => !(Number(item.id) === Number(show.id) && Number(item.season || 1) === seasonNum),
        );
        if (filtered.length > 0) nextPremieres[dKey] = filtered;
      }

      if (esPremiereDate.trim()) {
        const targetList = [...(nextPremieres[esPremiereDate.trim()] ?? [])];
        targetList.push({
          id: show.id,
          title: show.title,
          season: seasonNum,
          platform: esPlatform.trim() || null,
        });
        nextPremieres[esPremiereDate.trim()] = targetList;
      }

      await upsertAppSetting(SPAIN_PREMIERES_KEY, JSON.stringify(nextPremieres));
      setEditingSeasonNum(null);
      settingsState.reload();
    } catch (e) {
      setError(`No se pudo guardar la información de la temporada. ${explicarError(e)}`);
    } finally {
      setSavingSeason(false);
    }
  };

  const handleDeletePremiere = async (match: SpainPremiereMatch) => {
    setSavingSeason(true);
    setError(null);
    try {
      const nextPremieres: SpainPremieresMap = { ...spainPremieres };
      const updatedDay = (nextPremieres[match.dateIso] ?? []).filter((_, idx) => idx !== match.indexInDay);
      if (updatedDay.length > 0) nextPremieres[match.dateIso] = updatedDay;
      else delete nextPremieres[match.dateIso];
      await upsertAppSetting(SPAIN_PREMIERES_KEY, JSON.stringify(nextPremieres));
      if (editingSeasonNum !== null) {
        setEsPremiereDate('');
        setEsPlatform('');
      }
      settingsState.reload();
    } catch {
      setError('No se pudo eliminar el estreno en España.');
    } finally {
      setSavingSeason(false);
    }
  };

  const handleSave = async (event: FormEvent, episode: Episode) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const cambios = {
        name: name.trim() || null,
        airdate: airdate || null,
        runtime: runtime.trim() ? Number(runtime) : null,
        role_override: role,
        special_tag: specialTag || null,
      };
      await updateEpisode(episode.tvmaze_episode_id, cambios);
      setEditingId(null);
      olvidarCalendario();
      onEpisodio({ ...episode, ...cambios });
    } catch (e) {
      setError(`No se pudo guardar el episodio. ${explicarError(e)}`);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (episode: Episode) => {
    if (!window.confirm(`¿Eliminar el episodio T${episode.season}·E${episode.number}?`)) return;
    setError(null);
    try {
      await deleteEpisode(episode.tvmaze_episode_id);
      olvidarCalendario();
      onBorrado(episode.tvmaze_episode_id);
    } catch (e) {
      setError(`No se pudo eliminar el episodio. ${explicarError(e)}`);
    }
  };

  const handleCreateEpisode = async (event: FormEvent) => {
    event.preventDefault();
    const seasonNum = Number(newSeason);
    const epNum = Number(newEpNumber);
    if (!Number.isInteger(seasonNum) || seasonNum <= 0) {
      setError('Indica un número de temporada válido (mayor que 0).');
      return;
    }
    if (!Number.isInteger(epNum) || epNum <= 0) {
      setError('Indica un número de episodio válido (mayor que 0).');
      return;
    }

    const minutos = newEpRuntime.trim() ? Number(newEpRuntime) : null;
    if (minutos !== null && (!Number.isInteger(minutos) || minutos < 1 || minutos > 1000)) {
      setError('La duración va en minutos, entre 1 y 1000. También puedes dejarla vacía.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const resultado = await guardarEpisodioNuevo({
        showId: show.id,
        season: seasonNum,
        number: epNum,
        name: newEpName.trim() || null,
        airdate: newEpAirdate || null,
        runtime: minutos,
        role_override: newEpRole,
        special_tag: newEpSpecialTag || null,
      });
      avisar(
        resultado.existia
          ? `T${seasonNum} · E${epNum} ya existía: he actualizado sus datos`
          : `Guardado: T${seasonNum} · E${epNum}`,
      );

      olvidarCalendario();
      onEpisodio(resultado.episodio);
      setShowAddModal(false);
      setOpenSeason(seasonNum);
    } catch (e) {
      setError(`No se pudo añadir el episodio. ${explicarError(e)}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4 rounded-2xl border border-pastel-accent/25 bg-pastel-cream/60 p-4 dark:bg-slate-800/60">
      {error && !showAddModal && (
        <p role="alert" className="rounded-xl bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700">
          {error}
        </p>
      )}

      {showAddModal && (
        <Capa>
<div
          role="dialog"
          aria-modal="true"
          aria-label="Añadir episodio"
          className="sv-velo fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
        >
          <div className="sv-hoja max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-xl dark:border-slate-700 dark:bg-slate-900">
            <div className="mb-4 flex items-center justify-between gap-2">
              <h4 className="text-base font-black text-slate-900 dark:text-white">
                Añadir episodio · {show.title}
              </h4>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                aria-label="Cerrar"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleCreateEpisode} className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">Temporada</span>
                  <input
                    type="number"
                    min={1}
                    required
                    value={newSeason}
                    onChange={(e) => {
                      setNewSeason(e.target.value);
                      const t = Number(e.target.value);
                      if (!numeroTocado && Number.isInteger(t) && t > 0) setNewEpNumber(String(siguienteNumero(t)));
                    }}
                    placeholder="Ej: 1"
                    className={inputClass}
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">Episodio</span>
                  <input
                    type="number"
                    min={1}
                    required
                    value={newEpNumber}
                    onChange={(e) => {
                      setNumeroTocado(true);
                      setNewEpNumber(e.target.value);
                    }}
                    placeholder="Ej: 1"
                    className={inputClass}
                  />
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">Título del episodio</span>
                <input
                  value={newEpName}
                  onChange={(e) => setNewEpName(e.target.value)}
                  placeholder="Título del episodio (opcional)"
                  className={inputClass}
                />
              </label>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Fecha de emisión (opcional)
                  </span>
                  <input
                    type="date"
                    value={newEpAirdate}
                    onChange={(e) => setNewEpAirdate(e.target.value)}
                    className={inputClass}
                  />
                  <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                    Puedes dejarla vacía y añadirla más adelante.
                  </span>
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">Duración (min)</span>
                  <input
                    type="number"
                    min={1}
                    value={newEpRuntime}
                    onChange={(e) => setNewEpRuntime(e.target.value)}
                    placeholder="Ej: 45"
                    className={inputClass}
                  />
                </label>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">Categoría</span>
                  <select
                    value={newEpRole}
                    onChange={(e) => setNewEpRole(e.target.value as EpisodeRole)}
                    className={inputClass}
                  >
                    {ROLE_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">Etiqueta especial</span>
                  <select
                    value={newEpSpecialTag}
                    onChange={(e) => setNewEpSpecialTag(e.target.value as '' | NonNullable<SpecialTag>)}
                    className={inputClass}
                  >
                    {SPECIAL_TAG_OPTIONS.map((option) => (
                      <option key={option.value || 'normal'} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {error && (
                <p key={error} role="alert" className="sv-sacude rounded-xl bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 dark:bg-rose-950/60 dark:text-rose-200">
                  {error}
                </p>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="rounded-xl px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-xl bg-pastel-accent px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-pastel-accentHover disabled:opacity-60"
                >
                  {saving ? 'Guardando...' : 'Guardar episodio'}
                </button>
              </div>
            </form>
          </div>
        </div>
</Capa>
      )}

      {seasons.length === 0 ? (
        <p className="text-sm text-slate-500">
          Todavía no hay temporadas ni episodios cargados para esta serie.
        </p>
      ) : (
        seasons.map(([season, list]) => {
          const isOpen = openSeason === season;
          const key = `${show.id}-${season}`;
          const headerLabel = (seasonHeaders[key] ?? '').trim() || `Temporada ${season} · ${list.length} episodios`;
          const noteText = (seasonNotes[key] ?? '').trim();
          const position = seasonNotePositions[key] === 'before' ? 'before' : 'after';
          const seasonPremieres = premiereMatchesBySeason.get(season) ?? [];

          const noteBanner = noteText ? (
            <div className="border-t border-slate-200 bg-pastel-mauve/80 px-4 py-2.5 text-xs font-semibold text-pastel-mauveInk dark:border-slate-700 dark:bg-pastel-mauveDark dark:text-pastel-mauveInkDark">
              {noteText}
            </div>
          ) : null;

          const episodesList = (
            <ul className="divide-y divide-slate-200 border-t border-slate-200 dark:divide-slate-700 dark:border-slate-700">
              {list.map((episode) => {
                const isEditing = editingId === episode.tvmaze_episode_id;
                const activeRole = episode.role_override ?? 'regular';
                const roleOption = ROLE_OPTIONS.find((item) => item.value === activeRole);
                return (
                  <li key={episode.tvmaze_episode_id} className="px-4 py-2.5">
                    {isEditing ? (
                      <form
                        onSubmit={(e) => handleSave(e, episode)}
                        className="space-y-3 rounded-xl bg-pastel-cream/70 p-3 dark:bg-slate-800/70"
                      >
                        <label className="block space-y-1">
                          <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">Título del episodio</span>
                          <input value={name} onChange={(e) => setName(e.target.value)} className={inputClass} />
                        </label>
                        <div className="grid gap-3 sm:grid-cols-3">
                          <label className="block space-y-1">
                            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">Fecha de Emisión</span>
                            <input type="date" value={airdate} onChange={(e) => setAirdate(e.target.value)} className={inputClass} />
                          </label>
                          <label className="block space-y-1">
                            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">Minutos</span>
                            <input inputMode="numeric" value={runtime} onChange={(e) => setRuntime(e.target.value)} className={inputClass} />
                          </label>
                          <label className="block space-y-1">
                            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">Categoría</span>
                            <select value={role} onChange={(e) => setRole(e.target.value as EpisodeRole)} className={inputClass}>
                              {ROLE_OPTIONS.map((option) => (
                                <option key={option.value} value={option.value}>
                                  {option.label}
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>
                        <label className="block space-y-1">
                          <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">Etiqueta especial</span>
                          <select
                            value={specialTag}
                            onChange={(e) => setSpecialTag(e.target.value as '' | NonNullable<SpecialTag>)}
                            className={inputClass}
                          >
                            {SPECIAL_TAG_OPTIONS.map((option) => (
                              <option key={option.value || 'normal'} value={option.value}>
                                {option.label}
                              </option>
                            ))}
                          </select>
                        </label>
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="rounded-xl px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-700"
                          >
                            Cancelar
                          </button>
                          <button
                            type="submit"
                            disabled={saving}
                            className="rounded-xl bg-pastel-accent px-4 py-1.5 text-xs font-bold text-white hover:bg-pastel-accentHover disabled:opacity-60"
                          >
                            Guardar cambios
                          </button>
                        </div>
                      </form>
                    ) : (
                      <div className="flex items-center justify-between gap-3 text-sm">
                        <div className="min-w-0">
                          <p className="truncate text-xs font-bold text-slate-900 dark:text-white">
                            <span className="mr-1.5 text-pastel-accent">E{episode.number}</span>
                            {episode.name ?? `Episodio ${episode.number}`}
                            {roleOption?.badgeClass && (
                              <span className={`ml-2 inline-block rounded-full px-2 py-0.5 text-[10px] font-bold ${roleOption.badgeClass}`}>
                                {roleOption.label}
                              </span>
                            )}
                            {episode.special_tag && (
                              <span className={`ml-2 inline-block rounded-full px-2 py-0.5 text-[10px] font-bold ${SPECIAL_TAG_STYLES[episode.special_tag]}`}>
                                {SPECIAL_TAG_LABELS[episode.special_tag]}
                              </span>
                            )}
                          </p>
                          <p className="text-xs text-slate-500">
                            {episode.airdate ? formatDate(episode.airdate) : 'Sin fecha'}
                            {episode.runtime ? ` · ${episode.runtime} min` : ''}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            aria-label={`Editar episodio ${episode.number}`}
                            onClick={() => startEdit(episode)}
                            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition hover:bg-pastel-rose hover:text-pastel-accentHover dark:text-slate-300"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Eliminar episodio ${episode.number}`}
                            onClick={() => handleDelete(episode)}
                            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition hover:bg-rose-50 hover:text-rose-700 dark:text-slate-300"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          );

          return (
            <div
              key={season}
              className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900"
            >
              <div className="flex items-center justify-between gap-2 px-4 py-3 transition hover:bg-pastel-cream/60 dark:hover:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setOpenSeason(isOpen ? null : season)}
                  aria-expanded={isOpen}
                  className="flex flex-1 items-center justify-between text-left"
                >
                  <p className="text-xs font-black uppercase tracking-wide text-pastel-accent">{headerLabel}</p>
                  <ChevronDown
                    className={`h-4 w-4 text-slate-500 transition-transform duration-300 ${isOpen ? 'rotate-180' : ''}`}
                  />
                </button>

                <button
                  type="button"
                  onClick={() => openSeasonEditor(season, list.length)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 transition hover:border-pastel-accent hover:text-pastel-accent dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  <Pencil className="h-3 w-3" />
                  Editar
                </button>
              </div>

              {isOpen && (
                <div>
                  {position === 'before' && noteBanner}
                  {episodesList}
                  {position === 'after' && noteBanner}

                  {seasonPremieres.length > 0 && (
                    <div className="space-y-2 border-t border-slate-200 bg-slate-50/70 px-4 py-3 dark:border-slate-700 dark:bg-slate-800/40">
                      {seasonPremieres.map((match) => (
                        <div
                          key={`${match.dateIso}-${match.indexInDay}`}
                          className="flex items-center justify-between gap-2 rounded-xl bg-pastel-mauve/90 px-3 py-2 text-xs text-pastel-mauveInk dark:bg-pastel-mauveDark dark:text-pastel-mauveInkDark"
                        >
                          <p className="font-semibold">
                            Estreno en España: <span className="font-bold">{formatDate(match.dateIso)}</span>
                            {match.entry.platform ? ` en ${match.entry.platform}` : ''}
                          </p>
                          <button
                            type="button"
                            disabled={savingSeason}
                            onClick={() => handleDeletePremiere(match)}
                            aria-label="Eliminar estreno en España de esta temporada"
                            className="rounded-lg p-1 text-pastel-mauveInk transition hover:bg-pastel-mauveDot/40 dark:text-pastel-mauveInkDark dark:hover:bg-pastel-mauveDot/30"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {editingSeasonNum === season && (
                    <form
                      onSubmit={(e) => handleSaveSeason(e, season, list.length)}
                      className="space-y-3 border-t border-slate-200 bg-pastel-cream/50 p-4 dark:border-slate-700 dark:bg-slate-800/40"
                    >
                      <p className="text-xs font-bold text-slate-900 dark:text-white">
                        Editar Temporada {season}
                      </p>
                      <label className="block space-y-1">
                        <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                          Texto de temporada y episodios
                        </span>
                        <input
                          type="text"
                          value={seasonHeaderText}
                          onChange={(e) => setSeasonHeaderText(e.target.value)}
                          placeholder={`Temporada ${season} · ${list.length} episodios`}
                          className={inputClass}
                        />
                      </label>

                      <div className="grid gap-3 sm:grid-cols-2">
                        <label className="block space-y-1">
                          <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                            Fecha Estreno en España
                          </span>
                          <input
                            type="date"
                            value={esPremiereDate}
                            onChange={(e) => setEsPremiereDate(e.target.value)}
                            className={inputClass}
                          />
                        </label>
                        <label className="block space-y-1">
                          <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                            Plataforma / Cadena en España
                          </span>
                          <input
                            type="text"
                            value={esPlatform}
                            onChange={(e) => setEsPlatform(e.target.value)}
                            placeholder="Ej: Disney+"
                            className={inputClass}
                          />
                        </label>
                      </div>

                      <label className="block space-y-1">
                        <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                          Mensaje adicional sobre la temporada (opcional)
                        </span>
                        <input
                          type="text"
                          value={seasonMessage}
                          onChange={(e) => setSeasonMessage(e.target.value)}
                          placeholder="Ej: Estreno en España: 26 nov 2026 en Disney+"
                          className={inputClass}
                        />
                      </label>

                      {seasonMessage.trim() && (
                        <label className="block space-y-1">
                          <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                            Posición del mensaje
                          </span>
                          <select
                            value={notePosition}
                            onChange={(e) => setNotePosition(e.target.value as SeasonNotePosition)}
                            className={inputClass}
                          >
                            <option value="before">Antes de la lista de episodios</option>
                            <option value="after">Después de la lista de episodios</option>
                          </select>
                        </label>
                      )}

                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingSeasonNum(null)}
                          className="rounded-xl px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-700"
                        >
                          Cancelar
                        </button>
                        <button
                          type="submit"
                          disabled={savingSeason}
                          className="rounded-xl bg-pastel-accent px-4 py-1.5 text-xs font-bold text-white hover:bg-pastel-accentHover disabled:opacity-60"
                        >
                          {savingSeason ? 'Guardando...' : 'Guardar temporada'}
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              )}
            </div>
          );
        })
      )}
      <div className="flex flex-wrap gap-2">
        {seasons.length > 0 && (
          <button type="button" onClick={() => openAddEpisodeModal()} className={BOTON_ANADIR}>
            <Plus className="h-3.5 w-3.5" />
            Añadir episodio
          </button>
        )}
        <button type="button" onClick={() => openAddEpisodeModal(ultimaTemporada + 1)} className={BOTON_ANADIR}>
          <Plus className="h-3.5 w-3.5" />
          Añadir temporada {ultimaTemporada + 1}
        </button>
      </div>
      {children}
    </div>
  );
}
