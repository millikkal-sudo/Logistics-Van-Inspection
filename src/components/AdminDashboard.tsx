'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { BulkImport } from './BulkImport';
import type { Drift } from '@/lib/crewDrift';
import type { OpenItem } from '@/lib/openItems';
import { CaloMark } from './CaloMark';
import { PlateScanner, type PlateReading } from './PlateScanner';
import type {
  Area,
  CheckAction,
  CheckCause,
  CheckItem,
  Driver,
  InspectionStatus,
  Van,
} from '@/lib/types';

type Tab =
  | 'reports'
  | 'training'
  | 'awards'
  | 'onboarding'
  | 'areas'
  | 'vans'
  | 'drivers'
  | 'options';

type ReportRow = {
  id: string;
  performedAt: string;
  plate: string;
  areaName: string;
  driverName: string;
  helperName: string | null;
  inspectorName: string;
  status: InspectionStatus;
  dispatchBlocked: boolean;
  failedCount: number;
  tempReadingC: number | null;
  notes: string | null;
};

type FailureDetail = {
  label: string;
  critical: boolean;
  numericValue: number | null;
  note: string | null;
  causeLabel: string | null;
  actionLabel: string | null;
  photoUrls: string[];
};

type Detail = {
  id: string;
  plate: string;
  driverName: string;
  helperName: string | null;
  inspectorName: string;
  notes: string | null;
  failures: FailureDetail[];
  passedCount: number;
};

const STATUS_META: Record<InspectionStatus, { label: string; text: string; bg: string }> = {
  compliant: { label: 'Cleared', text: 'text-pass', bg: 'bg-pass-soft' },
  noncompliant: { label: 'Non-compliant', text: 'text-fail', bg: 'bg-fail-soft' },
  // Retired. Kept so historic records still render.
  action_required: { label: 'Non-compliant', text: 'text-fail', bg: 'bg-fail-soft' },
};

const isoDaysAgo = (days: number): string =>
  new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);

type Props = {
  areas: Area[];
  vans: Van[];
  drivers: Driver[];
  causes: CheckCause[];
  actions: CheckAction[];
  checkItems: CheckItem[];
  openItems: OpenItem[];
  drift: Drift[];
  isAdmin: boolean;
};

export const AdminDashboard = ({
  areas,
  vans,
  drivers,
  causes,
  actions,
  checkItems,
  openItems,
  drift,
  isAdmin,
}: Props) => {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>('reports');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  /**
   * Every admin write goes through here.
   *
   * router.refresh re-runs the server page, which is what makes the new
   * data appear. It is also the slow part, so the button is disabled and
   * labelled for the whole round trip rather than only until the fetch
   * resolves: a control that looks ready while the list is still stale
   * invites a second click.
   */
  const call = async (path: string, method: string, body: unknown): Promise<boolean> => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch(path, {
        method,
        headers: { 'Content-Type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      if (!response.ok) {
        const payload: unknown = await response.json();
        const message =
          typeof payload === 'object' && payload !== null && 'error' in payload
            ? String((payload as { error: unknown }).error)
            : 'Something went wrong';
        setError(message);
        return false;
      }
      // A delete can report side effects, such as a helper being
      // unpaired. Silently doing that would be worse than saying so.
      const payload: unknown = await response.json().catch(() => null);
      if (typeof payload === 'object' && payload !== null) {
        const record = payload as Record<string, unknown>;
        if (typeof record.note === 'string') {
          setNotice(record.note);
        }
      }

      router.refresh();
      return true;
    } catch {
      setError('Could not reach the server');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const areaName = (id: string | null): string =>
    areas.find((area) => area.id === id)?.name ?? 'Unassigned';

  return (
    <div className="mx-auto min-h-screen max-w-5xl bg-surface-page">
      <header className="bg-brand-bold px-6 pb-4 pt-6">
        <div className="mb-5">
          <CaloMark invert />
        </div>
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-content-invert-secondary">
              UAE · Manager view
            </div>
            <h1 className="text-3xl font-black tracking-tight text-content-invert">Van check admin</h1>
          </div>
          <a
            href="/"
            className="rounded-lg bg-invert-subtle px-3 py-2 text-xs font-bold text-content-invert"
          >
            Back to checks
          </a>
        </div>

        {busy && (
          <div className="mt-3 text-xs font-bold text-content-invert-secondary">Saving…</div>
        )}

        <nav className="mt-4 flex gap-1 overflow-x-auto">
          {(
            [
              'reports',
              'training',
              'awards',
              'areas',
              'vans',
              'drivers',
              'options',
            ] as Tab[]
          ).map(
            (key) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`whitespace-nowrap rounded-lg px-4 py-2 text-sm font-bold capitalize ${
                tab === key ? 'bg-content-invert text-brand-bold' : 'text-content-invert-secondary'
              }`}
            >
              {key}
            </button>
            ),
          )}
        </nav>
      </header>

      <div key={tab} className="screen p-4 sm:p-6">
        {notice !== null && (
          <div className="mb-4 flex items-start justify-between gap-3 rounded-lg bg-hold-soft p-4">
            <p className="text-sm font-medium leading-relaxed text-hold">{notice}</p>
            <button
              type="button"
              onClick={() => setNotice(null)}
              aria-label="Dismiss"
              className="shrink-0 text-hold"
            >
              ✕
            </button>
          </div>
        )}

        {error !== null && (
          <div className="mb-4 flex items-start justify-between gap-3 rounded-lg bg-fail-soft p-4">
            <p className="text-sm font-medium leading-relaxed text-fail">{error}</p>
            <button
              type="button"
              onClick={() => setError(null)}
              aria-label="Dismiss"
              className="shrink-0 text-fail"
            >
              ✕
            </button>
          </div>
        )}

        {tab === 'reports' && (
          <>
            <CrewDriftPanel drift={drift} busy={busy} onCall={call} />
            <div className="mt-4">
              <Reports areas={areas} openItems={openItems} onGo={setTab} />
            </div>
          </>
        )}


        {tab === 'training' && <TrainingTab areas={areas} />}

        {tab === 'awards' && <AwardsTab drivers={drivers} />}

        {tab === 'onboarding' && <OnboardingTab drivers={drivers} />}

        {tab === 'options' && (
          <OptionsTab
            causes={causes}
            actions={actions}
            checkItems={checkItems}
            busy={busy}
            onCall={call}
          />
        )}

        {tab === 'areas' && (
          <AreasTab areas={areas} busy={busy} isAdmin={isAdmin} onCall={call} />
        )}

        {tab === 'vans' && (
          <VansTab
            vans={vans}
            areas={areas}
            busy={busy}
            areaName={areaName}
            onCall={call}
            onRefresh={() => router.refresh()}
          />
        )}

        {tab === 'drivers' && (
          <DriversTab
            drivers={drivers}
            vans={vans}
            areas={areas}
            busy={busy}
            areaName={areaName}
            onCall={call}
            onRefresh={() => router.refresh()}
          />
        )}
      </div>
    </div>
  );
};

/* ---------------------------- narrative UI ---------------------------- */

/**
 * The headline figure as a ring.
 *
 * A percentage in a box is a fact. The same number as a filled ring is
 * a judgement you can make at a glance from across a desk, which is how
 * this screen actually gets read.
 */
const Ring = ({ value }: { value: number }) => (
  <div
    className="grid h-28 w-28 shrink-0 place-items-center rounded-full"
    style={{
      background: `conic-gradient(var(--brand-50) ${value}%, var(--base-30) 0)`,
    }}
  >
    <span className="grid h-[88px] w-[88px] place-items-center rounded-full bg-surface-card text-2xl font-black text-content-contrast">
      {value}%
    </span>
  </div>
);

/** Emoji, label, number, one line of context. Tappable. */
const ExploreTile = ({
  emoji,
  label,
  value,
  caption,
  tone = 'plain',
  onClick,
}: {
  emoji: string;
  label: string;
  value: string;
  caption: string;
  tone?: 'plain' | 'alert' | 'good';
  onClick: () => void;
}) => (
  <button
    type="button"
    onClick={onClick}
    className={`flex min-h-[150px] flex-col gap-1.5 rounded-xl border p-4 text-left transition-colors active:scale-[0.98] ${
      tone === 'alert'
        ? 'border-fail-soft bg-fail-soft'
        : tone === 'good'
          ? 'border-brand-light bg-brand-light'
          : 'border-line bg-surface-card hover:border-brand'
    }`}
  >
    <span className="text-3xl leading-9">{emoji}</span>
    <span className="text-xs text-content-secondary">{label}</span>
    <span className="text-2xl font-bold text-content-contrast">{value}</span>
    <span className="text-xs text-content-secondary">{caption}</span>
  </button>
);

/** A row with an initial, a middle, and a chevron. */
const Row = ({
  avatar,
  title,
  sub,
  detail,
  tone,
  onClick,
}: {
  avatar: string;
  title: string;
  sub: string;
  detail?: string;
  tone?: 'bad' | 'warn';
  onClick?: () => void;
}) => {
  const body = (
    <>
      {tone === undefined ? (
        <div className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-brand-light text-sm font-bold text-brand">
          {avatar}
        </div>
      ) : (
        <span
          className={`h-2.5 w-2.5 shrink-0 rounded-full ${tone === 'bad' ? 'bg-fail' : 'bg-hold'}`}
        />
      )}
      <div className="min-w-0 flex-1">
        <div className="truncate text-base font-bold text-content">{title}</div>
        <div className="text-xs text-content-secondary">{sub}</div>
        {detail !== undefined && (
          <div className="mt-0.5 text-xs text-content-secondary">{detail}</div>
        )}
      </div>
      {onClick !== undefined && <span className="shrink-0 text-xl text-content-tertiary">›</span>}
    </>
  );

  const shell = 'flex min-h-16 w-full items-center gap-3.5 rounded-xl border border-line bg-surface-card px-4 py-3.5 text-left';

  return onClick === undefined ? (
    <div className={shell}>{body}</div>
  ) : (
    <button type="button" onClick={onClick} className={`${shell} hover:border-brand`}>
      {body}
    </button>
  );
};

/** Big emoji, one line. Better than a blank panel. */
const Empty = ({ emoji, children }: { emoji: string; children: React.ReactNode }) => (
  <div className="px-5 py-10 text-center text-sm text-content-secondary">
    <div className="text-5xl leading-[52px]">{emoji}</div>
    <div className="mt-2">{children}</div>
  </div>
);

const initials = (name: string): string =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0] ?? '')
    .join('')
    .toUpperCase() || '?';

/**
 * The conclusion first, in a sentence, then the evidence.
 *
 * A grid of tiles makes a reader do the interpreting. Saying "every
 * check proven" or "checks need more proof" does it for them, and the
 * ring carries the number they would have looked for anyway.
 */
const Hero = ({
  stats,
  previous,
  period,
  openItems,
}: {
  stats: Stats;
  previous: Stats;
  period: string;
  openItems: OpenItem[];
}) => {
  const hour = new Date(Date.now() + 4 * 60 * 60 * 1000).getUTCHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const delta = stats.compliancePct - previous.compliancePct;

  if (stats.checks === 0) {
    return (
      <div>
        <p className="text-sm text-content-secondary">{greeting}</p>
        <h1 className="mt-1 text-4xl font-black leading-[44px] text-content-contrast">
          No checks in this period.
        </h1>
        <p className="mt-2 text-base text-content-secondary">
          Rounds filed by a supervisor show up here within seconds.
        </p>
      </div>
    );
  }

  const headline =
    stats.compliancePct === 100
      ? 'Every vehicle <em>cleared</em>.'
      : stats.compliancePct >= 90
        ? 'Nearly every vehicle <em>cleared</em>.'
        : stats.compliancePct >= 70
          ? 'Some vehicles went out <em>with faults</em>.'
          : 'Too many vehicles went out <em>with faults</em>.';

  return (
    <div>
      <p className="text-sm text-content-secondary">{greeting}</p>
      <div className="mt-2 flex flex-wrap items-center gap-5">
        <Ring value={stats.compliancePct} />
        <div className="min-w-[260px] flex-1">
          <h1
            className="text-3xl font-black leading-10 text-content-contrast [&_em]:not-italic [&_em]:text-brand"
            dangerouslySetInnerHTML={{ __html: headline }}
          />
          <p className="mt-2 text-base text-content-secondary">
            {stats.cleared} of {stats.checks} check{stats.checks === 1 ? '' : 's'} passed every
            point, across {stats.vansCovered} vehicle{stats.vansCovered === 1 ? '' : 's'}.
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {Math.round(delta) === 0 ? (
              <span className="rounded-full bg-surface-page px-2.5 py-1 text-xs font-bold text-content-secondary">
                same as {period}
              </span>
            ) : (
              <span
                className={`rounded-full px-2.5 py-1 text-xs font-bold ${
                  delta > 0 ? 'bg-pass-soft text-pass' : 'bg-fail-soft text-fail'
                }`}
              >
                {delta > 0 ? '▲' : '▼'} {Math.abs(Math.round(delta))} points
              </span>
            )}
            <span className="text-xs text-content-secondary">vs {period}</span>
            {openItems.length > 0 && (
              <span className="rounded-full bg-hold-soft px-2.5 py-1 text-xs font-bold text-hold">
                {openItems.length} still open
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

type NeedsItem = { tone: 'bad' | 'warn'; title: string; sub: string; owner: string };

/**
 * Everything waiting on a person, with the person named.
 *
 * An item with no owner is a fact nobody acts on. The owner line is the
 * difference between a dashboard that reports and one that moves work.
 */
const buildNeeds = (openItems: OpenItem[], records: ReportRow[]): NeedsItem[] => {
  const items: NeedsItem[] = [];

  for (const item of openItems.filter((entry) => entry.daysOpen >= 3)) {
    items.push({
      tone: 'bad',
      title: `${item.plate} · ${item.checkLabel}`,
      sub: `Open ${item.daysOpen} days${item.causeLabel === null ? '' : `, ${item.causeLabel.toLowerCase()}`}`,
      owner: item.actionLabel === 'Reported to workshop' ? 'Workshop' : item.driverName,
    });
  }

  for (const item of openItems.filter((entry) => entry.daysOpen < 3)) {
    items.push({
      tone: 'warn',
      title: `${item.plate} · ${item.checkLabel}`,
      sub: item.daysOpen === 0 ? 'Opened today' : `Open ${item.daysOpen} days`,
      owner: item.driverName,
    });
  }

  const flagged = records.filter((row) => row.status !== 'compliant' && row.failedCount > 1);
  for (const row of flagged.slice(0, 3)) {
    items.push({
      tone: 'warn',
      title: `${row.plate} · ${row.failedCount} failures in one check`,
      sub: `${row.areaName}, ${new Date(row.performedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`,
      owner: row.driverName,
    });
  }

  return items;
};

const NeedsYou = ({ items }: { items: NeedsItem[] }) => {
  const [showAll, setShowAll] = useState(false);
  const visible = showAll ? items : items.slice(0, 3);

  if (items.length === 0) {
    return (
      <div className="rounded-xl bg-pass-soft p-4 text-sm font-medium text-pass">
        🎉 All clear. Nothing needs you right now.
      </div>
    );
  }

  return (
    <div className="rounded-2xl bg-surface-page p-4">
      <div className="space-y-2.5">
        {visible.map((item) => (
          <Row
            key={`${item.title}-${item.sub}`}
            avatar=""
            tone={item.tone}
            title={item.title}
            sub={item.sub}
            detail={`Owner: ${item.owner}`}
          />
        ))}
      </div>

      {items.length > 3 && (
        <button
          type="button"
          onClick={() => setShowAll(!showAll)}
          className="mt-3 inline-flex min-h-10 items-center rounded-full bg-brand-light px-4 text-sm font-bold text-brand"
        >
          {showAll ? 'Show fewer' : `See all ${items.length}`}
        </button>
      )}
    </div>
  );
};

/* ------------------------------ reports ------------------------------ */

type Stats = {
  checks: number;
  cleared: number;
  nonCompliant: number;
  compliancePct: number;
  vansCovered: number;
  worstTempC: number | null;
};

type DefectCount = { checkLabel: string; causeLabel: string; category: string; count: number };
type QueueEntry = {
  personId: string;
  areaName: string;
  lastTrainedAt: string | null;
  personName: string;
  role: 'driver' | 'helper';
  trainableCount: number;
  nonTrainableCount: number;
  flaggedCount: number;
  causes: string[];
  priority: 'session' | 'watch';
  reason: string;
};
type SystemicIssue = {
  checkLabel: string;
  causeLabel: string;
  category: string;
  peopleAffected: number;
  count: number;
  reason: string;
};
type Topic = {
  checkLabel: string;
  causes: string[];
  areaCounts: { areaName: string; count: number }[];
  people: {
    personId: string;
    personName: string;
    role: 'driver' | 'helper';
    areaName: string;
    count: number;
  }[];
};

type Insight = {
  topics: Topic[];
  watch: QueueEntry[];
  defects: DefectCount[];
  queue: QueueEntry[];
  systemic: SystemicIssue[];
};

type ReportPayload = {
  records: ReportRow[];
  stats: Stats;
  previous: Stats;
};

type PresetKey = 'today' | 'week' | 'last7' | 'month' | 'lastMonth' | 'custom';

const iso = (date: Date): string => {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
};

/**
 * Presets rather than two typed date fields. Picking a range was friction
 * on every single visit, and the page opened on zeros because nothing was
 * selected. This week is the default so it is useful on load.
 */
const resolvePreset = (key: PresetKey): { from: string; to: string } | null => {
  const now = new Date();

  if (key === 'today') {
    return { from: iso(now), to: iso(now) };
  }
  if (key === 'week') {
    const monday = new Date(now);
    // getDay() is 0 on Sunday, which belongs to the week just ended.
    const offset = (now.getDay() + 6) % 7;
    monday.setDate(now.getDate() - offset);
    return { from: iso(monday), to: iso(now) };
  }
  if (key === 'last7') {
    const start = new Date(now);
    start.setDate(now.getDate() - 6);
    return { from: iso(start), to: iso(now) };
  }
  if (key === 'month') {
    return { from: iso(new Date(now.getFullYear(), now.getMonth(), 1)), to: iso(now) };
  }
  if (key === 'lastMonth') {
    return {
      from: iso(new Date(now.getFullYear(), now.getMonth() - 1, 1)),
      to: iso(new Date(now.getFullYear(), now.getMonth(), 0)),
    };
  }
  return null;
};

const PRESETS: { key: PresetKey; label: string }[] = [
  { key: 'today', label: 'Today' },
  { key: 'week', label: 'This week' },
  { key: 'last7', label: 'Last 7 days' },
  { key: 'month', label: 'This month' },
  { key: 'lastMonth', label: 'Last month' },
  { key: 'custom', label: 'Custom' },
];

const Reports = ({
  areas,
  openItems,
  onGo,
}: {
  areas: Area[];
  openItems: OpenItem[];
  onGo: (tab: Tab) => void;
}) => {
  const initial = resolvePreset('week') ?? { from: iso(new Date()), to: iso(new Date()) };

  const [preset, setPreset] = useState<PresetKey>('week');
  const [from, setFrom] = useState(initial.from);
  const [to, setTo] = useState(initial.to);
  const [areaId, setAreaId] = useState('');
  const [data, setData] = useState<ReportPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'compliant' | 'noncompliant'>('all');
  const [areaFilter, setAreaFilter] = useState('');

  /** Vaguer than the data, but readable. "vs previous" told nobody what. */
  const periodLabel =
    preset === 'today'
      ? 'yesterday'
      : preset === 'week' || preset === 'last7'
        ? 'last week'
        : preset === 'month' || preset === 'lastMonth'
          ? 'last month'
          : 'the period before';

  const params = (): string => {
    const search = new URLSearchParams({ from, to });
    if (areaId !== '') {
      search.set('areaId', areaId);
    }
    return search.toString();
  };

  const load = useCallback(
    async (nextFrom: string, nextTo: string, nextArea: string): Promise<void> => {
      setLoading(true);
      try {
        const search = new URLSearchParams({ from: nextFrom, to: nextTo });
        if (nextArea !== '') {
          search.set('areaId', nextArea);
        }
        const response = await fetch(`/api/reports?${search.toString()}`);
        setData(response.ok ? ((await response.json()) as ReportPayload) : null);
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  // Load on mount and whenever the window changes, so the page is never
  // sitting on stale zeros waiting for a button press.
  useEffect(() => {
    void load(from, to, areaId);
  }, [from, to, areaId, load]);

  const choosePreset = (key: PresetKey): void => {
    setPreset(key);
    const range = resolvePreset(key);
    if (range !== null) {
      setFrom(range.from);
      setTo(range.to);
    }
  };



  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-line bg-surface-card p-4">
        <div className="flex flex-wrap gap-2">
          {PRESETS.map((option) => (
            <button
              key={option.key}
              type="button"
              onClick={() => choosePreset(option.key)}
              className={`rounded-full px-4 py-2 text-sm font-bold ${
                preset === option.key
                  ? 'bg-brand-action text-content-invert'
                  : 'bg-surface-page text-content-secondary'
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>

        <div className="mt-3 flex flex-wrap items-end gap-3">
          {preset === 'custom' && (
            <>
              <label className="text-xs font-bold uppercase tracking-wide text-content-secondary">
                From
                <input
                  type="date"
                  value={from}
                  onChange={(event) => setFrom(event.target.value)}
                  className="mt-1 block rounded-sm border border-line bg-surface-page px-3 py-2 text-sm font-normal text-content"
                />
              </label>
              <label className="text-xs font-bold uppercase tracking-wide text-content-secondary">
                To
                <input
                  type="date"
                  value={to}
                  onChange={(event) => setTo(event.target.value)}
                  className="mt-1 block rounded-sm border border-line bg-surface-page px-3 py-2 text-sm font-normal text-content"
                />
              </label>
            </>
          )}

          <label className="text-xs font-bold uppercase tracking-wide text-content-secondary">
            Area
            <select
              value={areaId}
              onChange={(event) => setAreaId(event.target.value)}
              className="mt-1 block rounded-sm border border-line bg-surface-page px-3 py-2 text-sm font-normal text-content"
            >
              <option value="">All areas</option>
              {areas.map((area) => (
                <option key={area.id} value={area.id}>
                  {area.name}
                </option>
              ))}
            </select>
          </label>

          <a
            href={`/api/reports/pdf?${params()}`}
            className="rounded-full bg-brand-action px-6 py-2.5 text-sm font-bold text-content-invert"
          >
            Download PDF
          </a>

          <span className="text-xs text-content-secondary">
            {loading ? 'Loading…' : `${from} to ${to}`}
          </span>
        </div>
      </div>

      {data !== null && (() => {
        // Filters the table only. The tiles keep reporting the whole
        // range, so a search cannot quietly change what the numbers mean.
        // Historic records may carry the retired action_required
        // status, so anything not compliant counts as non-compliant.
        const visible = data.records.filter((row) => {
          const failed = row.status !== 'compliant';
          if (statusFilter === 'compliant' && failed) {
            return false;
          }
          if (statusFilter === 'noncompliant' && !failed) {
            return false;
          }
          if (areaFilter !== '' && row.areaName !== areaFilter) {
            return false;
          }
          return matches(
            search,
            row.plate,
            row.driverName,
            row.helperName,
            row.areaName,
            row.inspectorName,
          );
        });

        const areasInRange: string[] = [
          ...new Set<string>(data.records.map((row) => row.areaName)),
        ].sort();
        const failedCount = data.records.filter((row) => row.status !== 'compliant').length;
        const needsItems = buildNeeds(openItems, data.records);

        return (
        <>
          <Hero
            stats={data.stats}
            previous={data.previous}
            period={periodLabel}
            openItems={openItems}
          />

          <div>
            <h2 className="mb-3 mt-6 text-2xl font-bold text-content-contrast">
              Needs you{' '}
              {needsItems.length > 0 && (
                <span className="align-middle rounded-full bg-fail-soft px-2.5 py-1 text-xs font-bold text-fail">
                  {needsItems.length}
                </span>
              )}
            </h2>
            <NeedsYou items={needsItems} />
          </div>

          <div>
            <h2 className="mb-3 mt-6 text-2xl font-bold text-content-contrast">Explore</h2>
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
              <ExploreTile
                emoji="🚐"
                label="Vehicles checked"
                value={String(data.stats.vansCovered)}
                caption={`${data.stats.checks} check${data.stats.checks === 1 ? '' : 's'} filed`}
                onClick={() => onGo('vans')}
              />
              <ExploreTile
                emoji={data.stats.nonCompliant === 0 ? '✅' : '⚠️'}
                label="Non-compliant"
                value={String(data.stats.nonCompliant)}
                caption={
                  data.stats.nonCompliant === 0 ? 'nothing to close out' : 'failures to close out'
                }
                tone={data.stats.nonCompliant === 0 ? 'good' : 'alert'}
                onClick={() => setStatusFilter('noncompliant')}
              />
              <ExploreTile
                emoji="🧊"
                label="Highest temperature"
                value={
                  data.stats.worstTempC === null
                    ? '—'
                    : `${data.stats.worstTempC.toFixed(1)}°C`
                }
                caption={
                  data.stats.worstTempC === null
                    ? 'no readings'
                    : data.stats.worstTempC > 5
                      ? `${(data.stats.worstTempC - 5).toFixed(1)}°C over the limit`
                      : 'within 0 to 5°C'
                }
                tone={
                  data.stats.worstTempC !== null && data.stats.worstTempC > 5 ? 'alert' : 'good'
                }
                onClick={() => setStatusFilter('noncompliant')}
              />
              <ExploreTile
                emoji="🎓"
                label="Training"
                value="Queue"
                caption="who needs a session"
                onClick={() => onGo('training')}
              />
              <ExploreTile
                emoji="🏅"
                label="Driver of the month"
                value="Awards"
                caption="three zones, two criteria"
                onClick={() => onGo('awards')}
              />
              <ExploreTile
                emoji="📄"
                label="Audit pack"
                value="PDF"
                caption="photographs embedded"
                onClick={() => window.open(`/api/reports/pdf?${params()}`, '_blank')}
              />
            </div>
          </div>

          <h2 className="mb-3 mt-6 text-2xl font-bold text-content-contrast">Every check</h2>

          <div className="space-y-3">
            <SearchBox
              value={search}
              onChange={setSearch}
              placeholder="Search by plate, driver, helper, area or inspector"
              count={visible.length}
              total={data.records.length}
            />

            <div className="flex flex-wrap items-center gap-2">
              <FilterChip
                label="All"
                count={data.records.length}
                active={statusFilter === 'all'}
                onClick={() => setStatusFilter('all')}
              />
              <FilterChip
                label="Cleared"
                count={data.records.length - failedCount}
                active={statusFilter === 'compliant'}
                tone="pass"
                onClick={() => setStatusFilter('compliant')}
              />
              <FilterChip
                label="Non-compliant"
                count={failedCount}
                active={statusFilter === 'noncompliant'}
                tone="fail"
                onClick={() => setStatusFilter('noncompliant')}
              />

              {areasInRange.length > 1 && (
                <>
                  <span className="mx-1 h-5 w-px bg-line" aria-hidden="true" />
                  <FilterChip
                    label="All areas"
                    active={areaFilter === ''}
                    onClick={() => setAreaFilter('')}
                  />
                  {areasInRange.map((name) => (
                    <FilterChip
                      key={name}
                      label={name}
                      count={data.records.filter((row) => row.areaName === name).length}
                      active={areaFilter === name}
                      onClick={() => setAreaFilter(name)}
                    />
                  ))}
                </>
              )}
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-line bg-surface-card">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line text-[11px] uppercase tracking-wide text-content-secondary">
                <tr>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Area</th>
                  <th className="px-4 py-3">Van</th>
                  <th className="px-4 py-3">Driver</th>
                  <th className="px-4 py-3">Temp</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((row) => (
                  <InspectionRow key={row.id} row={row} />
                ))}
              </tbody>
            </table>

            {visible.length === 0 && (
              <p className="p-8 text-center text-sm text-content-secondary">
                {data.records.length === 0
                  ? 'No checks in that range.'
                  : 'Nothing matches the current filters. The tiles above still cover the whole range.'}
              </p>
            )}
          </div>
        </>
        );
      })()}
    </div>
  );
};

/**
 * The opening read.
 *
 * A dashboard that opens on a table makes you work out the position
 * yourself. This says it in a sentence, puts the one thing that needs a
 * person next, and makes everything else a door rather than a tab you
 * have to know about.
 */
const Overview = ({
  data,
  openItems,
  periodLabel,
  onGo,
}: {
  data: ReportPayload;
  openItems: OpenItem[];
  periodLabel: string;
  onGo: (tab: Tab) => void;
}) => {
  const pct = data.stats.compliancePct;
  const stale = openItems.filter((item) => item.daysOpen >= 3);
  const hotTemp = data.stats.worstTempC !== null && data.stats.worstTempC > 5;

  const hour = new Date(Date.now() + 4 * 60 * 60 * 1000).getUTCHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  // The headline states the position rather than labelling the number.
  const headline =
    data.stats.checks === 0
      ? 'No checks recorded yet.'
      : pct === 100
        ? 'Every vehicle cleared.'
        : pct >= 90
          ? 'Nearly every vehicle cleared.'
          : pct >= 70
            ? 'Some vehicles need a look.'
            : 'Compliance needs attention.';

  const ringTone = pct >= 90 ? '' : pct >= 70 ? 'warn' : 'bad';

  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm text-content-secondary">{greeting}, Aflah</p>

        <div className="mt-2 flex flex-wrap items-center gap-6">
          <div className="ring" style={{ ['--p' as string]: pct } as React.CSSProperties}>
            <span className={ringTone === '' ? 'text-pass' : ''}>{pct}%</span>
          </div>

          <div className="min-w-[240px] flex-1">
            <h2 className="text-3xl font-black leading-tight tracking-tight text-content">
              {headline}
            </h2>
            <p className="mt-2 text-sm text-content-secondary">
              {data.stats.cleared} of {data.stats.checks} check
              {data.stats.checks === 1 ? '' : 's'} passed {periodLabel === 'yesterday' ? 'today' : 'this period'}, across{' '}
              {data.stats.vansCovered} vehicle{data.stats.vansCovered === 1 ? '' : 's'}.
            </p>
          </div>
        </div>
      </div>

      {(stale.length > 0 || hotTemp) && (
        <div>
          <h3 className="mb-3 text-xl font-bold text-content">Needs you</h3>
          <div className="space-y-2">
            {hotTemp && (
              <div className="item">
                <span className="dot bad" />
                <div className="main">
                  <div className="text-sm font-bold text-content">
                    A vehicle read {data.stats.worstTempC?.toFixed(1)}&deg;C
                  </div>
                  <div className="text-xs text-content-secondary">
                    {((data.stats.worstTempC ?? 0) - 5).toFixed(1)}&deg;C above the limit. Worth
                    knowing whether the unit failed or the reading was taken too early.
                  </div>
                </div>
              </div>
            )}

            {stale.length > 0 && (
              <button type="button" onClick={() => onGo('reports')} className="item">
                <span className="dot warn" />
                <div className="main">
                  <div className="text-sm font-bold text-content">
                    {stale.length} failure{stale.length === 1 ? '' : 's'} open 3 days or more
                  </div>
                  <div className="text-xs text-content-secondary">
                    Oldest is {openItems[0]?.plate} at {openItems[0]?.daysOpen} days.
                  </div>
                </div>
                <span className="chev">&rsaquo;</span>
              </button>
            )}
          </div>
        </div>
      )}

      <div>
        <h3 className="mb-3 text-xl font-bold text-content">Explore</h3>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <button
            type="button"
            onClick={() => onGo('reports')}
            className={`tile ${data.stats.nonCompliant > 0 ? 'alert' : 'good'}`}
          >
            <span className="emo">&#128203;</span>
            <span className="text-xs text-content-secondary">Non-compliant</span>
            <b>{data.stats.nonCompliant}</b>
            <span className="text-xs text-content-secondary">
              {data.stats.nonCompliant === 0 ? 'nothing to close out' : 'failures to close out'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => onGo('reports')}
            className={`tile ${openItems.length > 0 ? 'alert' : 'good'}`}
          >
            <span className="emo">&#128275;</span>
            <span className="text-xs text-content-secondary">Open items</span>
            <b>{openItems.length}</b>
            <span className="text-xs text-content-secondary">
              {openItems.length === 0
                ? 'everything cleared'
                : `oldest ${openItems[0]?.daysOpen ?? 0} days`}
            </span>
          </button>

          <button type="button" onClick={() => onGo('training')} className="tile">
            <span className="emo">&#127891;</span>
            <span className="text-xs text-content-secondary">Training</span>
            <b>&rsaquo;</b>
            <span className="text-xs text-content-secondary">sessions worth running</span>
          </button>

          <button type="button" onClick={() => onGo('awards')} className="tile">
            <span className="emo">&#11088;</span>
            <span className="text-xs text-content-secondary">Driver of the month</span>
            <b>&rsaquo;</b>
            <span className="text-xs text-content-secondary">three zones</span>
          </button>

          <button
            type="button"
            onClick={() => onGo('reports')}
            className={`tile ${hotTemp ? 'alert' : 'good'}`}
          >
            <span className="emo">&#127777;</span>
            <span className="text-xs text-content-secondary">Highest temperature</span>
            <b>
              {data.stats.worstTempC === null ? '\u2014' : `${data.stats.worstTempC.toFixed(1)}\u00b0`}
            </b>
            <span className="text-xs text-content-secondary">
              {hotTemp ? 'above the 5 degree limit' : 'within range'}
            </span>
          </button>

          <button type="button" onClick={() => onGo('vans')} className="tile">
            <span className="emo">&#128667;</span>
            <span className="text-xs text-content-secondary">Fleet</span>
            <b>{data.stats.vansCovered}</b>
            <span className="text-xs text-content-secondary">checked this period</span>
          </button>
        </div>
      </div>
    </div>
  );
};

/**
 * A row that expands to show the evidence. Only failed checks have
 * anything to show, so a fully compliant inspection does not expand:
 * an empty panel is a worse answer than no panel.
 */
const InspectionRow = ({ row }: { row: ReportRow }) => {
  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [loading, setLoading] = useState(false);

  const hasDetail = row.failedCount > 0 || (row.notes !== null && row.notes !== '');

  const toggle = async (): Promise<void> => {
    if (open) {
      setOpen(false);
      return;
    }
    setOpen(true);

    if (detail === null) {
      setLoading(true);
      try {
        const response = await fetch(`/api/inspections/${row.id}`);
        if (response.ok) {
          setDetail((await response.json()) as Detail);
        }
      } finally {
        setLoading(false);
      }
    }
  };

  return (
    <>
      <tr
        className={`border-b border-line last:border-b-0 ${hasDetail ? 'cursor-pointer hover:bg-surface-page' : ''}`}
        onClick={hasDetail ? () => void toggle() : undefined}
      >
        <td className="px-4 py-3 text-xs text-content-secondary">
          {new Date(row.performedAt).toLocaleString('en-GB', {
            day: '2-digit',
            month: 'short',
            hour: '2-digit',
            minute: '2-digit',
          })}
        </td>
        <td className="px-4 py-3">{row.areaName}</td>
        <td className="px-4 py-3 font-bold text-content">
          {row.plate}
          {hasDetail && (
            <span className="ml-2 text-xs font-normal text-brand">
              {open ? '\u25be' : '\u25b8'}{' '}
              {row.failedCount > 0
                ? `${row.failedCount} issue${row.failedCount > 1 ? 's' : ''}`
                : 'note'}
            </span>
          )}
        </td>
        <td className="px-4 py-3">
          {row.driverName}
          {row.helperName !== null && (
            <span className="text-xs text-content-secondary"> + {row.helperName}</span>
          )}
        </td>
        <td
          className={`px-4 py-3 tabular-nums ${row.tempReadingC === null ? 'text-content-secondary' : ''}`}
        >
          {row.tempReadingC === null ? '\u2014' : `${row.tempReadingC.toFixed(1)}\u00b0C`}
        </td>
        <td className="px-4 py-3">
          <span
            className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${STATUS_META[row.status].bg} ${STATUS_META[row.status].text}`}
          >
            {STATUS_META[row.status].label}
          </span>
        </td>
      </tr>

      {open && (
        <tr className="border-b border-line bg-surface-page">
          <td colSpan={6} className="px-4 py-4">
            {loading && <p className="text-sm text-content-secondary">Loading evidence\u2026</p>}

            {detail !== null && (
              <div className="space-y-4">
                {detail.failures.map((failure) => (
                  <div key={failure.label} className="rounded-xl border border-line bg-surface-card p-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-content">
                        {failure.label}
                        {failure.causeLabel !== null && `: ${failure.causeLabel}`}
                      </span>
                      {failure.actionLabel !== null && (
                        <span className="rounded-full bg-pass-soft px-2 py-0.5 text-[10px] font-bold text-pass">
                          {failure.actionLabel}
                        </span>
                      )}
                      {failure.critical && (
                        <span className="rounded bg-hold-soft px-1.5 py-0.5 text-[9px] font-bold text-hold">
                          BLOCKED DISPATCH
                        </span>
                      )}
                      {failure.numericValue !== null && (
                        <span className="text-xs font-bold text-fail">
                          {failure.numericValue.toFixed(1)}\u00b0C
                        </span>
                      )}
                    </div>

                    {failure.note !== null && failure.note !== '' && (
                      <p className="mt-1 text-sm text-content-secondary">{failure.note}</p>
                    )}

                    {failure.photoUrls.length > 0 ? (
                      <div className="mt-3 flex flex-wrap gap-3">
                        {failure.photoUrls.map((url) => (
                          <a key={url} href={url} target="_blank" rel="noreferrer">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={url}
                              alt={`Evidence for ${failure.label}`}
                              className="h-40 w-40 rounded-sm border border-line object-cover"
                            />
                          </a>
                        ))}
                      </div>
                    ) : (
                      <p className="mt-2 text-xs text-hold">No photo attached.</p>
                    )}
                  </div>
                ))}

                {detail.notes !== null && detail.notes !== '' && (
                  <div className="rounded-xl border border-line bg-surface-card p-4">
                    <div className="text-[11px] font-bold uppercase tracking-wide text-content-secondary">
                      Inspector&rsquo;s notes
                    </div>
                    <p className="mt-1 text-sm text-content">{detail.notes}</p>
                  </div>
                )}

                <p className="text-xs text-content-secondary">
                  {detail.passedCount} check{detail.passedCount === 1 ? '' : 's'} passed, recorded
                  by {detail.inspectorName}. Photo links expire after an hour.
                </p>
              </div>
            )}
          </td>
        </tr>
      )}
    </>
  );
};

const TONES = {
  pass: { text: 'text-pass', bg: 'bg-pass-soft' },
  hold: { text: 'text-hold', bg: 'bg-hold-soft' },
  fail: { text: 'text-fail', bg: 'bg-fail-soft' },
  plain: { text: 'text-content', bg: 'bg-surface-card' },
} as const;

/**
 * A figure with no baseline is decoration, so every tile carries the
 * same figure for the previous period.
 *
 * The change is spelled out rather than shown as an arrow. An arrow
 * alone cannot say whether a move was good: failures rising from 5 to 14
 * was drawing a downward arrow, which read as an improvement.
 */
const Tile = ({
  label,
  value,
  caption,
  change,
  tone,
}: {
  label: string;
  value: string;
  caption: string;
  change?: {
    /** Signed. Positive means the figure went up, good or not. */
    amount: number;
    /** "points", "vehicles", "failures". */
    unit: string;
    /** Whether a rise is good news here. */
    riseIsGood: boolean;
    /** "last week", "yesterday". */
    period: string;
  };
  tone: keyof typeof TONES;
}) => {
  const meta = TONES[tone];
  const rounded = change === undefined ? 0 : Math.round(change.amount);
  const better = change === undefined ? false : rounded > 0 === change.riseIsGood;

  return (
    <div className={`rounded-xl border border-line p-4 ${meta.bg}`}>
      <div className="text-[11px] font-bold uppercase tracking-wide text-content-secondary">
        {label}
      </div>

      <div className={`mt-1 text-4xl font-black ${meta.text}`}>{value}</div>

      <div className="mt-1 text-xs text-content-secondary">{caption}</div>

      {change !== undefined && (
        <div
          className={`mt-2 text-xs font-bold ${
            rounded === 0 ? 'text-content-secondary' : better ? 'text-pass' : 'text-fail'
          }`}
        >
          {rounded === 0
            ? `Same as ${change.period}`
            : `${Math.abs(rounded)} ${change.unit} ${rounded > 0 ? 'more' : 'fewer'} than ${change.period}`}
        </div>
      )}
    </div>
  );
};


/* ------------------------------- shared ------------------------------- */

type CallFn = (path: string, method: string, body: unknown) => Promise<boolean>;

const Field = ({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) => (
  <label className="text-xs font-bold uppercase tracking-wide text-content-secondary">
    {label}
    {children}
  </label>
);

/**
 * Filters a list in place. Lists reach a few hundred rows once the whole
 * fleet is loaded, and scrolling to find one plate is the slow part of
 * every edit.
 */
/**
 * Filters the table only, the same as the search box. The tiles keep
 * reporting the whole range, so narrowing the list cannot quietly change
 * what the percentages mean.
 */
const FilterChip = ({
  label,
  count,
  active,
  tone = 'plain',
  onClick,
}: {
  label: string;
  count?: number;
  active: boolean;
  tone?: 'plain' | 'pass' | 'fail';
  onClick: () => void;
}) => {
  const activeStyle =
    tone === 'pass'
      ? 'bg-pass text-content-invert'
      : tone === 'fail'
        ? 'bg-fail text-content-invert'
        : 'bg-brand-bold text-content-invert';

  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`rounded-full px-3.5 py-1.5 text-xs font-bold ${
        active ? activeStyle : 'border border-line bg-surface-card text-content-secondary'
      }`}
    >
      {label}
      {count !== undefined && (
        <span className={active ? 'ml-1.5 opacity-80' : 'ml-1.5 text-content-tertiary'}>
          {count}
        </span>
      )}
    </button>
  );
};

/**
 * Complaints are logged here rather than in the Drivers tab: this is
 * the screen where they matter, and keeping the criteria and the
 * evidence together means nobody has to go looking.
 */
const ComplaintsLog = ({
  drivers,
  month,
  onChanged,
}: {
  drivers: Driver[];
  month: string;
  onChanged: () => void;
}) => {
  const [items, setItems] = useState<ComplaintRow[]>([]);
  const [driverId, setDriverId] = useState('');
  const [occurredOn, setOccurredOn] = useState(new Date().toISOString().slice(0, 10));
  const [source, setSource] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<'paste' | 'one'>('paste');
  const [text, setText] = useState('');
  const [sheetUrl, setSheetUrl] = useState('');
  const [preview, setPreview] = useState<ComplaintPreview | null>(null);

  const monthStart = `${month}-01`;
  const monthEnd = new Date(
    Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0),
  )
    .toISOString()
    .slice(0, 10);

  const load = useCallback(async (): Promise<void> => {
    const response = await fetch(`/api/complaints?from=${monthStart}&to=${monthEnd}`);
    if (response.ok) {
      setItems((await response.json()) as ComplaintRow[]);
    }
  }, [monthStart, monthEnd]);

  useEffect(() => {
    void load();
  }, [load]);

  /** Previewed before anything is written: a misspelled name would put
      a complaint on the wrong person and cost them the award. */
  const send = async (commitNow: boolean): Promise<void> => {
    setBusy(true);
    try {
      const response = await fetch('/api/complaints', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, sheetUrl, occurredOn, commit: commitNow }),
      });
      if (!response.ok) {
        return;
      }
      const body = (await response.json()) as ComplaintPreview & { imported?: number };
      setPreview(body);

      if (commitNow) {
        setText('');
        setSheetUrl('');
        setPreview(null);
        await load();
        onChanged();
      }
    } finally {
      setBusy(false);
    }
  };

  const check = (): Promise<void> => send(false);
  const commit = (): Promise<void> => send(true);

  const add = async (): Promise<void> => {
    setBusy(true);
    try {
      const response = await fetch('/api/complaints', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ driverId, occurredOn, source, note }),
      });
      if (response.ok) {
        setDriverId('');
        setSource('');
        setNote('');
        await load();
        onChanged();
      }
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string): Promise<void> => {
    await fetch(`/api/complaints?id=${id}`, { method: 'DELETE' });
    await load();
    onChanged();
  };

  return (
    <div className="overflow-hidden rounded-xl border border-line bg-surface-card">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
      >
        <div>
          <div className="text-sm font-bold text-content">Customer complaints</div>
          <p className="mt-0.5 text-xs text-content-secondary">
            {items.length === 0
              ? 'None logged this month'
              : `${items.length} this month, each one rules that driver out`}
          </p>
        </div>
        <span className="shrink-0 text-xs font-bold text-brand">{open ? 'Hide' : 'Manage'}</span>
      </button>

      {open && (
        <div className="border-t border-line">
          <div className="border-b border-line bg-surface-page p-4">
            <div className="flex gap-2">
              {(['paste', 'one'] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => {
                    setMode(option);
                    setPreview(null);
                  }}
                  className={`rounded-full px-4 py-2 text-xs font-bold ${
                    mode === option
                      ? 'bg-brand-action text-content-invert'
                      : 'border border-line bg-surface-card text-content-secondary'
                  }`}
                >
                  {option === 'paste' ? 'Upload the month' : 'Add one'}
                </button>
              ))}
            </div>

            {mode === 'paste' && (
              <div className="mt-3 space-y-2">
                <div className="rounded-lg border border-line bg-surface-card p-3 text-xs text-content-secondary">
                  <span className="font-mono font-bold text-content">
                    name, date, source, note
                  </span>
                  <br />
                  Keep the header row. Names must match the Drivers tab exactly. Dates can be
                  2026-09-30 or 30/09/2026, and a blank date uses the one below.
                </div>

                <textarea
                  value={text}
                  onChange={(event) => {
                    setText(event.target.value);
                    setPreview(null);
                  }}
                  rows={5}
                  placeholder={`name,date,source,note\nSajid,30/09/2026,App review,Late and rude\nSultan,28/09/2026,CS ticket,`}
                  className="w-full resize-y rounded-lg border border-line bg-surface-card p-3 font-mono text-xs text-content outline-none"
                />

                <input
                  value={sheetUrl}
                  onChange={(event) => {
                    setSheetUrl(event.target.value);
                    setPreview(null);
                  }}
                  placeholder="or paste a Google Sheet link"
                  className="w-full rounded-lg border border-line bg-surface-card p-3 font-mono text-xs text-content outline-none"
                />

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => void check()}
                    disabled={busy || (text.trim() === '' && sheetUrl.trim() === '')}
                    className="rounded-full bg-brand-action px-5 py-2 text-xs font-bold text-content-invert disabled:bg-disabled disabled:text-content-secondary"
                  >
                    {busy ? 'Checking…' : 'Check the list'}
                  </button>

                  {preview !== null && preview.valid.length > 0 && (
                    <button
                      type="button"
                      onClick={() => void commit()}
                      disabled={busy}
                      className="rounded-full bg-pass px-5 py-2 text-xs font-bold text-content-invert"
                    >
                      Log {preview.valid.length} complaint
                      {preview.valid.length === 1 ? '' : 's'}
                    </button>
                  )}
                </div>

                {preview !== null && preview.issues.length > 0 && (
                  <div className="overflow-hidden rounded-sm border border-line">
                    <div className="bg-fail-soft px-3 py-2 text-[11px] font-bold uppercase tracking-wide text-fail">
                      {preview.issues.length} row{preview.issues.length === 1 ? '' : 's'} skipped
                    </div>
                    {preview.issues.map((issue) => (
                      <div
                        key={`${issue.line}-${issue.reason}`}
                        className="border-t border-line bg-surface-card px-3 py-2 text-xs"
                      >
                        <span className="mr-2 text-content-secondary">Line {issue.line}</span>
                        <span className="font-bold text-fail">{issue.reason}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {mode === 'one' && (
          <div className="flex flex-wrap items-end gap-3 bg-surface-page p-4">
            <Field label="Who">
              <select
                value={driverId}
                onChange={(event) => setDriverId(event.target.value)}
                className={inputClass}
              >
                <option value="">Choose a person</option>
                {drivers
                  .filter((person) => person.active)
                  .map((person) => (
                    <option key={person.id} value={person.id}>
                      {person.fullName}
                    </option>
                  ))}
              </select>
            </Field>
            <Field label="When">
              <input
                type="date"
                value={occurredOn}
                onChange={(event) => setOccurredOn(event.target.value)}
                className={inputClass}
              />
            </Field>
            <Field label="Source">
              <input
                value={source}
                onChange={(event) => setSource(event.target.value)}
                placeholder="App review, call, CS ticket"
                className={inputClass}
              />
            </Field>
            <Field label="What happened">
              <input
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder="Optional"
                className={inputClass}
              />
            </Field>
            <button
              type="button"
              onClick={() => void add()}
              disabled={busy || driverId === ''}
              className="rounded-full bg-brand-action px-6 py-2.5 text-sm font-bold text-content-invert disabled:bg-disabled disabled:text-content-secondary"
            >
              Log it
            </button>
          </div>
          )}

          {items.map((item) => (
            <div
              key={item.id}
              className="flex flex-wrap items-center gap-3 border-t border-line px-4 py-2.5"
            >
              <span className="text-sm font-bold text-content">{item.driverName}</span>
              <span className="text-xs text-content-secondary">
                {new Date(item.occurredOn).toLocaleDateString('en-GB', {
                  day: 'numeric',
                  month: 'short',
                })}
                {item.source === null ? '' : ` · ${item.source}`}
              </span>
              {item.note !== null && (
                <span className="text-xs text-content-secondary">{item.note}</span>
              )}
              <button
                type="button"
                onClick={() => void remove(item.id)}
                className="ml-auto text-xs font-bold text-fail"
              >
                Remove
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

type ComplaintPreview = {
  valid: { line: number; driverName: string; occurredOn: string }[];
  issues: { line: number; input: string; reason: string }[];
};

type ComplaintRow = {
  id: string;
  driverId: string | null;
  driverName: string;
  occurredOn: string;
  source: string | null;
  note: string | null;
};

type Candidate = {
  personId: string;
  personName: string;
  areaName: string;
  plate: string;
  inspections: number;
  clean: number;
  cleanPct: number;
  complaints: number;
  vehicles: string[];
  disqualified: string | null;
  metMinimum: boolean;
};

type ZoneAward = {
  zone: number;
  zoneName: string;
  minimum: number;
  winner: Candidate | null;
  runnersUp: Candidate[];
  standings: Candidate[];
  note: string | null;
  excludedCount: number;
  excludedReasons: string[];
};

/**
 * Driver of the month, one per zone.
 *
 * The reasoning is shown, not just the result. An award nobody can audit
 * gets argued about, and a suspiciously clean record should be visible
 * rather than hidden behind a rosette.
 */
const AwardsTab = ({ drivers }: { drivers: Driver[] }) => {
  const dubaiNow = new Date(Date.now() + 4 * 60 * 60 * 1000);
  const [month, setMonth] = useState(dubaiNow.toISOString().slice(0, 7));
  const [awards, setAwards] = useState<ZoneAward[] | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async (): Promise<void> => {
    setLoading(true);
    try {
      const response = await fetch(`/api/awards?month=${month}`);
      if (response.ok) {
        setAwards((await response.json()) as ZoneAward[]);
      }
    } finally {
      setLoading(false);
    }
  }, [month]);

  useEffect(() => {
    void load();
  }, [load]);

  const monthLabel = new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-GB', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-line bg-surface-card p-4">
        <Field label="Month">
          <input
            type="month"
            value={month}
            onChange={(event) => setMonth(event.target.value)}
            className={inputClass}
          />
        </Field>
        <div className="pb-1">
          <p className="text-xs font-bold text-content">Two things to win</p>
          <p className="mt-0.5 text-xs text-content-secondary">
            Every inspection clean, and no customer complaints. Whoever managed that across the
            most inspections takes it.
          </p>
        </div>
      </div>

      {loading && <p className="p-8 text-center text-sm text-content-secondary">Loading…</p>}

      {!loading &&
        awards?.map((award) => (
          <div
            key={award.zone}
            className="overflow-hidden rounded-xl border border-line bg-surface-card"
          >
            <div className="border-b border-line px-4 py-3">
              <div className="text-sm font-bold text-content">{award.zoneName}</div>
              <p className="mt-0.5 text-xs text-content-secondary">
                {monthLabel} · at least {award.minimum} inspection
                {award.minimum === 1 ? '' : 's'} to qualify
              </p>
            </div>

            {award.winner === null ? (
              <p className="px-4 py-8 text-center text-sm text-content-secondary">{award.note}</p>
            ) : (
              <>
                <div className="flex items-center gap-4 bg-pass-soft px-4 py-4">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-pass text-xl text-content-invert">
                    ★
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-lg font-bold text-content">
                      {award.winner.personName}
                    </div>
                    <div className="text-xs text-content-secondary">
                      {award.winner.areaName} · {award.winner.vehicles.join(', ')}
                    </div>
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      <span className="rounded-full bg-pass px-2.5 py-0.5 text-[11px] font-bold text-content-invert">
                        {award.winner.inspections} inspections, all clean
                      </span>
                      <span className="rounded-full bg-pass px-2.5 py-0.5 text-[11px] font-bold text-content-invert">
                        No complaints
                      </span>
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="text-3xl font-black text-pass">
                      {award.winner.inspections}
                    </div>
                    <div className="text-[11px] text-content-secondary">clean checks</div>
                  </div>
                </div>

                {award.standings.length > 1 && (
                  <Standings standings={award.standings} />
                )}
              </>
            )}

            {award.excludedCount > 0 && (
              <p className="border-t border-line px-4 py-2 text-[11px] text-content-secondary">
                {award.excludedCount} driver{award.excludedCount === 1 ? '' : 's'} not in the
                running: {award.excludedReasons.join(', ')}.
              </p>
            )}
          </div>
        ))}

      <ComplaintsLog drivers={drivers} month={month} onChanged={() => void load()} />
    </div>
  );
};

/**
 * Everyone in the zone, ranked, with each criterion in its own column.
 *
 * The winner is only ever the top of this. Showing the whole list means
 * a judgement call can be made on the evidence rather than on trust:
 * someone ruled out for one complaint but otherwise spotless is visible
 * here, and might still deserve a word.
 */
const Standings = ({ standings }: { standings: Candidate[] }) => {
  const [open, setOpen] = useState(false);
  const inTheRunning = standings.filter(
    (person) => person.disqualified === null && person.metMinimum,
  ).length;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="flex w-full items-center justify-between gap-3 border-b border-line bg-surface-page px-4 py-2 text-left"
      >
        <span className="text-[11px] font-bold uppercase tracking-wide text-content-secondary">
          Full standings · {standings.length} drivers, {inTheRunning} in the running
        </span>
        <span className="text-xs font-bold text-brand">{open ? 'Hide' : 'Show'}</span>
      </button>

      {open && (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-line bg-surface-page text-content-secondary">
                <th className="px-4 py-2 font-medium">#</th>
                <th className="px-2 py-2 font-medium">Driver</th>
                <th className="px-2 py-2 font-medium">Area</th>
                <th className="px-2 py-2 font-medium">Vehicles</th>
                <th className="px-2 py-2 text-right font-medium">Checks</th>
                <th className="px-2 py-2 text-right font-medium">Clean</th>
                <th className="px-2 py-2 text-right font-medium">Complaints</th>
                <th className="px-4 py-2 font-medium">Standing</th>
              </tr>
            </thead>
            <tbody>
              {standings.map((person, index) => {
                const running = person.disqualified === null && person.metMinimum;
                return (
                  <tr
                    key={person.personId}
                    className={`border-b border-line last:border-b-0 ${
                      running ? '' : 'bg-surface-page'
                    }`}
                  >
                    <td className="px-4 py-2 text-content-secondary">
                      {running ? index + 1 : '—'}
                    </td>
                    <td className="px-2 py-2 font-bold text-content">{person.personName}</td>
                    <td className="px-2 py-2 text-content-secondary">{person.areaName}</td>
                    <td className="px-2 py-2 text-content-secondary">
                      {person.vehicles.join(', ')}
                    </td>
                    <td className="px-2 py-2 text-right text-content">{person.inspections}</td>
                    <td
                      className={`px-2 py-2 text-right font-bold ${
                        person.cleanPct === 100 ? 'text-pass' : 'text-content-secondary'
                      }`}
                    >
                      {person.clean}
                    </td>
                    <td
                      className={`px-2 py-2 text-right font-bold ${
                        person.complaints > 0 ? 'text-fail' : 'text-content-secondary'
                      }`}
                    >
                      {person.complaints}
                    </td>
                    <td className="px-4 py-2">
                      {person.disqualified !== null ? (
                        <span className="rounded bg-fail-soft px-2 py-0.5 text-[11px] font-bold text-fail">
                          {person.disqualified}
                        </span>
                      ) : !person.metMinimum ? (
                        <span className="rounded bg-hold-soft px-2 py-0.5 text-[11px] font-bold text-hold">
                          too few checks
                        </span>
                      ) : (
                        <span className="rounded bg-pass-soft px-2 py-0.5 text-[11px] font-bold text-pass">
                          in the running
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
};

type Stage = {
  id: string;
  code: string;
  label: string;
  helpText: string | null;
  durationDays: number;
};

type Person = {
  driverId: string;
  fullName: string;
  staffRole: 'driver' | 'helper';
  state: 'not_started' | 'in_progress' | 'complete';
  stagesDone: number;
  stagesTotal: number;
  fleetDay: number | null;
  fleetDays: number | null;
};

type Progress = {
  stageId: string;
  startedOn: string | null;
  completedOn: string | null;
};

const STATE_META = {
  in_progress: { label: 'In progress', dot: 'dot warn' },
  not_started: { label: 'Not started', dot: 'dot bad' },
  complete: { label: 'Onboarded', dot: 'dot' },
} as const;

const describe = (person: Person): string => {
  if (person.state === 'complete') {
    return 'All stages done';
  }
  if (person.state === 'not_started') {
    return 'Nothing recorded yet';
  }
  if (person.fleetDay !== null && person.fleetDays !== null) {
    return `Day ${person.fleetDay} of ${person.fleetDays} on fleet`;
  }
  return `${person.stagesDone} of ${person.stagesTotal} stages done`;
};

/**
 * Onboarding: two classroom sessions, then seven days on the fleet.
 *
 * Opens on the people partway through, because that is where the work
 * is. Someone on day 6 of 7 needs signing off; someone who finished
 * last month does not need looking at.
 */
const OnboardingTab = ({ drivers }: { drivers: Driver[] }) => {
  const [stages, setStages] = useState<Stage[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [driverId, setDriverId] = useState('');
  const [progress, setProgress] = useState<Progress[]>([]);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [showComplete, setShowComplete] = useState(false);

  const load = useCallback(async (): Promise<void> => {
    const response = await fetch('/api/onboarding');
    if (response.ok) {
      const body = (await response.json()) as { stages: Stage[]; people: Person[] };
      setStages(body.stages);
      setPeople(body.people);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // What is already recorded for the chosen person, so the form opens
  // on their actual position rather than blank.
  useEffect(() => {
    if (driverId === '') {
      setProgress([]);
      return;
    }
    void (async () => {
      const response = await fetch(`/api/onboarding?driverId=${driverId}`);
      if (response.ok) {
        const body = (await response.json()) as { progress: Progress[] };
        setProgress(body.progress);
      }
    })();
  }, [driverId]);

  const save = async (
    stageId: string,
    field: 'startedOn' | 'completedOn',
    value: string,
  ): Promise<void> => {
    const existing = progress.find((row) => row.stageId === stageId);
    setBusy(true);
    setDone(null);
    try {
      const response = await fetch('/api/onboarding', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          driverId,
          stageId,
          startedOn: field === 'startedOn' ? value : (existing?.startedOn ?? null),
          completedOn: field === 'completedOn' ? value : (existing?.completedOn ?? null),
          notes: '',
        }),
      });

      if (!response.ok) {
        const body: unknown = await response.json();
        setDone(
          typeof body === 'object' && body !== null && 'error' in body
            ? String((body as { error: unknown }).error)
            : 'Could not save',
        );
        return;
      }

      setDone('Saved.');
      const refreshed = await fetch(`/api/onboarding?driverId=${driverId}`);
      if (refreshed.ok) {
        setProgress(((await refreshed.json()) as { progress: Progress[] }).progress);
      }
      await load();
    } finally {
      setBusy(false);
    }
  };

  const active = people.filter((person) => person.state !== 'complete');
  const complete = people.filter((person) => person.state === 'complete');
  const chosen = people.find((person) => person.driverId === driverId);

  return (
    <div className="space-y-4">
      {done !== null && (
        <div className="rounded-xl bg-pass-soft p-3 text-sm font-medium text-pass">{done}</div>
      )}

      <div className="overflow-hidden rounded-xl border border-line bg-surface-card">
        <div className="border-b border-line px-4 py-3">
          <div className="text-sm font-bold text-content">
            {active.length === 0 ? 'Everyone is onboarded' : `${active.length} still in onboarding`}
          </div>
          <p className="mt-0.5 text-xs text-content-secondary">
            Two classroom sessions, then seven days on the fleet. The inspector sees where
            someone is before starting a check on their van.
          </p>
        </div>

        {active.map((person) => (
          <div key={person.driverId} className="item border-0 border-b border-line last:border-b-0">
            <span className={STATE_META[person.state].dot} />
            <div className="main">
              <div className="text-sm font-bold text-content">{person.fullName}</div>
              <div className="text-xs text-content-secondary">
                {person.staffRole} &middot; {describe(person)}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setDriverId(person.driverId)}
              className="rounded-full border border-line px-4 py-1.5 text-xs font-bold text-brand"
            >
              {driverId === person.driverId ? 'Open' : 'Update'}
            </button>
          </div>
        ))}

        {active.length === 0 && (
          <p className="px-4 py-8 text-center text-sm text-content-secondary">
            Every active driver and helper has finished all three stages.
          </p>
        )}
      </div>

      <Panel title={chosen === undefined ? 'Record a stage' : `Onboarding: ${chosen.fullName}`}>
        <Field label="Who">
          <select
            value={driverId}
            onChange={(event) => setDriverId(event.target.value)}
            className={inputClass}
          >
            <option value="">Choose a person</option>
            {drivers
              .filter((person) => person.active)
              .map((person) => (
                <option key={person.id} value={person.id}>
                  {person.fullName}
                </option>
              ))}
          </select>
        </Field>

        {driverId !== '' && (
          <div className="mt-4 space-y-3">
            {stages.map((stage) => {
              const row = progress.find((entry) => entry.stageId === stage.id);
              const finished = row?.completedOn != null;

              return (
                <div
                  key={stage.id}
                  className={`rounded-lg border p-3 ${
                    finished ? 'border-pass bg-pass-soft' : 'border-line bg-surface-page'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="text-sm font-bold text-content">{stage.label}</span>
                      {stage.helpText !== null && (
                        <span className="ml-2 text-xs text-content-secondary">
                          {stage.helpText}
                        </span>
                      )}
                    </div>
                    {finished && (
                      <span className="rounded-full bg-pass px-2.5 py-0.5 text-[11px] font-bold text-content-invert">
                        Done
                      </span>
                    )}
                  </div>

                  <div className="mt-2 flex flex-wrap gap-3">
                    {/* Only a stage with a duration needs a start date.
                        A one hour session has a date, not a period. */}
                    {stage.durationDays > 0 && (
                      <Field label="Started">
                        <input
                          type="date"
                          value={row?.startedOn ?? ''}
                          disabled={busy}
                          onChange={(event) =>
                            void save(stage.id, 'startedOn', event.target.value)
                          }
                          className={inputClass}
                        />
                      </Field>
                    )}
                    <Field label={stage.durationDays > 0 ? 'Signed off' : 'Date'}>
                      <input
                        type="date"
                        value={row?.completedOn ?? ''}
                        disabled={busy}
                        onChange={(event) =>
                          void save(stage.id, 'completedOn', event.target.value)
                        }
                        className={inputClass}
                      />
                    </Field>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Panel>

      {complete.length > 0 && (
        <div className="overflow-hidden rounded-xl border border-line bg-surface-card">
          <button
            type="button"
            onClick={() => setShowComplete(!showComplete)}
            className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
          >
            <div className="text-sm font-bold text-content">{complete.length} onboarded</div>
            <span className="text-xs font-bold text-brand">
              {showComplete ? 'Hide' : 'Show'}
            </span>
          </button>

          {showComplete && (
            <div className="border-t border-line">
              {complete.map((person) => (
                <div
                  key={person.driverId}
                  className="flex items-center gap-3 border-b border-line px-4 py-2.5 last:border-b-0"
                >
                  <span className="dot" />
                  <span className="text-sm font-bold text-content">{person.fullName}</span>
                  <span className="text-xs text-content-secondary">{person.staffRole}</span>
                  <button
                    type="button"
                    onClick={() => setDriverId(person.driverId)}
                    className="ml-auto text-xs font-bold text-brand"
                  >
                    View
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

/**
 * Vans being driven by someone other than the person assigned.
 *
 * The inspector records who was actually there and is never asked why,
 * because at 06:30 she cannot know whether it is a sick day or a
 * handover. Three or more sightings in a fortnight answers it, and this
 * is where someone decides.
 */
const CrewDriftPanel = ({
  drift,
  busy,
  onCall,
}: {
  drift: Drift[];
  busy: boolean;
  onCall: CallFn;
}) => {
  const [open, setOpen] = useState(false);

  if (drift.length === 0) {
    return null;
  }

  return (
    <div className="overflow-hidden rounded-xl border border-line bg-surface-card">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
      >
        <div>
          <div className="text-sm font-bold text-content">
            {drift.length} van{drift.length === 1 ? '' : 's'} with a different driver
          </div>
          <p className="mt-0.5 text-xs text-content-secondary">
            Recorded on the round but not reassigned. Cover, or a handover nobody wrote down.
          </p>
        </div>
        <span className="shrink-0 text-xs font-bold text-brand">{open ? 'Hide' : 'Show'}</span>
      </button>

      {open && (
        <div className="border-t border-line">
          {drift.map((entry) => (
            <div
              key={`${entry.vanId}-${entry.actualDriverId}`}
              className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line px-4 py-3 last:border-b-0"
            >
              <div className="min-w-0 flex-1">
                <div className="text-sm font-bold text-content">
                  {entry.plate}{' '}
                  <span className="font-normal text-content-secondary">{entry.areaName}</span>
                </div>
                <div className="mt-0.5 text-xs text-content-secondary">
                  <span className="font-bold text-content">{entry.actualName}</span> drove it{' '}
                  {entry.timesSeen} of the last {entry.totalChecks} check
                  {entry.totalChecks === 1 ? '' : 's'}
                  {entry.assignedName === null
                    ? ', and nobody is assigned'
                    : `, but ${entry.assignedName} is still assigned`}
                  .
                </div>
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void onCall('/api/admin/drivers', 'PATCH', {
                    id: entry.actualDriverId,
                    staffRole: 'driver',
                    fullName: entry.actualName,
                    defaultVanId: entry.vanId,
                  })
                }
                className="shrink-0 rounded-full bg-brand-action px-4 py-1.5 text-xs font-bold text-content-invert"
              >
                Make it permanent
              </button>
            </div>
          ))}

          <p className="px-4 py-2 text-[11px] text-content-secondary">
            Leaving it alone is fine. This list only appears when the same person has driven the
            same van three or more times in a fortnight.
          </p>
        </div>
      )}
    </div>
  );
};

const SearchBox = ({
  value,
  onChange,
  placeholder,
  count,
  total,
}: {
  value: string;
  onChange: (next: string) => void;
  placeholder: string;
  count: number;
  total: number;
}) => (
  <div className="flex flex-wrap items-center gap-3">
    <input
      value={value}
      onChange={(event) => onChange(event.target.value)}
      placeholder={placeholder}
      aria-label={placeholder}
      className="min-w-[220px] flex-1 rounded-lg border border-line bg-surface-card px-3 py-2.5 text-sm text-content outline-none focus:border-brand"
    />
    <span className="text-xs text-content-secondary">
      {value.trim() === '' ? `${total} total` : `${count} of ${total}`}
    </span>
    {value.trim() !== '' && (
      <button
        type="button"
        onClick={() => onChange('')}
        className="text-xs font-bold text-brand"
      >
        Clear
      </button>
    )}
  </div>
);

const matches = (needle: string, ...haystack: (string | null | undefined)[]): boolean => {
  const term = needle.trim().toLowerCase();
  if (term === '') {
    return true;
  }
  return haystack.some((value) => (value ?? '').toLowerCase().includes(term));
};

const inputClass =
  'mt-1 block w-full rounded-lg border border-line bg-surface-page px-3 py-2 text-sm font-normal text-content outline-none focus:border-brand';

const Panel = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <div className="rounded-xl border border-line bg-surface-card p-4">
    <h2 className="mb-3 text-sm font-bold text-content">{title}</h2>
    {children}
  </div>
);

/**
 * Deactivate is always available. Delete is offered too, but the server
 * refuses it for anything named on a filed inspection — deleting that
 * would take the audit trail with it.
 */
const ActiveToggle = ({
  entity,
  id,
  label,
  active,
  busy,
  onCall,
  deletable = true,
}: {
  entity: string;
  id: string;
  label: string;
  active: boolean;
  busy: boolean;
  onCall: CallFn;
  deletable?: boolean;
}) => {
  const [confirming, setConfirming] = useState(false);

  if (confirming) {
    return (
      <div className="flex shrink-0 items-center gap-2">
        <span className="text-xs text-content-secondary">Delete permanently?</span>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setConfirming(false);
            void onCall(`/api/admin/${entity}?id=${id}`, 'DELETE', undefined);
          }}
          className="rounded-lg bg-fail px-3 py-1.5 text-xs font-bold text-content-invert"
        >
          Delete
        </button>
        <button
          type="button"
          onClick={() => setConfirming(false)}
          className="rounded-lg bg-surface-page px-3 py-1.5 text-xs font-bold text-content-secondary"
        >
          Cancel
        </button>
      </div>
    );
  }

  return (
    <div className="flex shrink-0 items-center gap-2">
      <button
        type="button"
        disabled={busy}
        onClick={() => void onCall(`/api/admin/${entity}`, 'PATCH', { id, active: !active })}
        className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
          active ? 'bg-hold-soft text-hold' : 'bg-pass-soft text-pass'
        }`}
      >
        {active ? 'Deactivate' : 'Reactivate'}
      </button>
      {deletable && (
        <button
          type="button"
          disabled={busy}
          aria-label={`Delete ${label}`}
          onClick={() => setConfirming(true)}
          className="rounded-lg border border-line px-3 py-1.5 text-xs font-bold text-fail"
        >
          Delete
        </button>
      )}
    </div>
  );
};

/* ------------------------------ training ------------------------------ */

const CATEGORY_LABELS: Record<string, string> = {
  supply: 'Supply',
  standards: 'Standards',
  wear: 'Wear',
  equipment: 'Equipment',
  behaviour: 'Behaviour',
  other: 'Other',
};

/**
 * The training view. Ranked by why things failed, not how often, because
 * seven uniform failures that are all missing shoes is a purchase order,
 * not a training session.
 */
const TrainingTab = ({ areas }: { areas: Area[] }) => {
  const [days, setDays] = useState(30);
  const [areaId, setAreaId] = useState('');
  const [insight, setInsight] = useState<Insight | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [showWatch, setShowWatch] = useState(false);


  /**
   * Records the session and drops those people from the queue. Dated
   * rather than dismissed, so anyone who fails again after today comes
   * back on their own.
   */
  const recordTraining = async (personIds: string[], subject?: string): Promise<void> => {
    if (personIds.length === 0) {
      return;
    }
    setSaving(true);
    setDone(null);
    try {
      const response = await fetch('/api/training', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // The check name is the topic, so nobody has to type it.
        body: JSON.stringify({ personIds, topic: subject }),
      });
      if (!response.ok) {
        const body: unknown = await response.json();
        setDone(
          typeof body === 'object' && body !== null && 'error' in body
            ? String((body as { error: unknown }).error)
            : 'Could not record the training',
        );
        return;
      }
      setDone(
        `Training recorded for ${personIds.length} ${personIds.length === 1 ? 'person' : 'people'}.`,
      );
      await load();
    } catch {
      setDone('Could not reach the server');
    } finally {
      setSaving(false);
    }
  };

  const load = useCallback(async (): Promise<void> => {
    setLoading(true);
    try {
      const search = new URLSearchParams({ days: String(days) });
      if (areaId !== '') {
        search.set('areaId', areaId);
      }
      // Its own endpoint now: the reports call no longer computes this,
      // so a filter change on the Reports tab is much cheaper.
      const response = await fetch(`/api/training?${search.toString()}`);
      if (response.ok) {
        setInsight((await response.json()) as Insight);
      }
    } finally {
      setLoading(false);
    }
  }, [days, areaId]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-line bg-surface-card p-4">
        <label className="text-xs font-bold uppercase tracking-wide text-content-secondary">
          Window
          <select
            value={days}
            onChange={(event) => setDays(Number(event.target.value))}
            className="mt-1 block rounded-sm border border-line bg-surface-page px-3 py-2 text-sm font-normal text-content"
          >
            <option value={7}>Last 7 days</option>
            <option value={30}>Last 30 days</option>
            <option value={90}>Last 90 days</option>
          </select>
        </label>

        <label className="text-xs font-bold uppercase tracking-wide text-content-secondary">
          Area
          <select
            value={areaId}
            onChange={(event) => setAreaId(event.target.value)}
            className="mt-1 block rounded-sm border border-line bg-surface-page px-3 py-2 text-sm font-normal text-content"
          >
            <option value="">All areas</option>
            {areas.map((area) => (
              <option key={area.id} value={area.id}>
                {area.name}
              </option>
            ))}
          </select>
        </label>

        <span className="text-xs text-content-secondary">{loading ? 'Loading…' : ''}</span>
      </div>

      {insight !== null && insight.systemic.length > 0 && (
        <div className="rounded-xl border border-line bg-hold-soft p-4">
          <div className="text-sm font-bold text-hold">Not a training problem</div>
          <p className="mt-0.5 text-xs text-content-secondary">
            These affect several people and share a cause training cannot change.
          </p>
          <div className="mt-3 space-y-2">
            {insight.systemic.map((issue) => (
              <div
                key={`${issue.checkLabel}-${issue.causeLabel}`}
                className="rounded-sm bg-surface-card p-3"
              >
                <div className="text-sm font-bold text-content">
                  {issue.checkLabel}: {issue.causeLabel}
                </div>
                <div className="mt-0.5 text-xs text-content-secondary">
                  {issue.count} time{issue.count === 1 ? '' : 's'} across {issue.peopleAffected}{' '}
                  people. {issue.reason}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {done !== null && (
        <div className="rounded-md bg-pass-soft p-3 text-sm font-medium text-pass">{done}</div>
      )}

      {done !== null && (
        <div className="rounded-md bg-pass-soft p-3 text-sm font-medium text-pass">{done}</div>
      )}

      {/* Grouped by what you would brief them on. A list of people is
          the wrong shape: nobody runs a session for one person and a
          cause code. */}
      <div className="overflow-hidden rounded-xl border border-line bg-surface-card">
        <div className="border-b border-line px-4 py-3">
          <div className="text-sm font-bold text-content">Sessions to run</div>
          <p className="mt-0.5 text-xs text-content-secondary">
            Grouped by what you would actually brief them on. Recording a session clears those
            people, and anyone who fails again afterwards returns on their own.
          </p>
        </div>

        {insight === null || insight.topics.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-content-secondary">
            {loading ? 'Loading…' : 'Nothing worth running a session on in this period.'}
          </p>
        ) : (
          insight.topics.map((topic) => (
            <TopicPanel
              key={topic.checkLabel}
              topic={topic}
              saving={saving}
              onRecord={(ids) => void recordTraining(ids, topic.checkLabel)}
            />
          ))
        )}
      </div>

      {insight !== null && insight.systemic.length > 0 && (
        <div className="overflow-hidden rounded-xl border border-line bg-surface-card">
          <div className="border-b border-line px-4 py-3">
            <div className="text-sm font-bold text-content">Not a training problem</div>
            <p className="mt-0.5 text-xs text-content-secondary">
              Send these to the right person instead. A session would change nothing.
            </p>
          </div>

          {insight.systemic.map((issue) => (
            <div
              key={`${issue.checkLabel}-${issue.causeLabel}`}
              className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-2.5 last:border-b-0"
            >
              <span className="rounded bg-hold-soft px-2 py-0.5 text-[11px] font-bold text-hold">
                {issue.category === 'supply' ? 'Stores' : issue.category === 'equipment' ? 'Workshop' : 'Replace'}
              </span>
              <span className="text-sm text-content">{issue.causeLabel}</span>
              <span className="ml-auto text-xs text-content-secondary">
                {issue.peopleAffected} {issue.peopleAffected === 1 ? 'person' : 'people'} ·{' '}
                {issue.count} time{issue.count === 1 ? '' : 's'}
              </span>
            </div>
          ))}
        </div>
      )}

      {insight !== null && insight.watch.length > 0 && (
        <div className="rounded-md bg-surface-card p-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-sm font-bold text-content">Watch list</div>
              <p className="mt-0.5 text-xs text-content-secondary">
                {insight.watch.length} {insight.watch.length === 1 ? 'person' : 'people'} with one
                failure and no pattern yet
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowWatch(!showWatch)}
              className="rounded-full border border-line px-4 py-1.5 text-xs font-bold text-brand"
            >
              {showWatch ? 'Hide' : 'Show'}
            </button>
          </div>

          {showWatch && (
            <div className="mt-3 space-y-2 border-t border-line pt-3">
              {insight.watch.map((entry) => (
                <div key={entry.personId} className="flex items-center gap-3 text-xs">
                  <span className="font-bold text-content">{entry.personName}</span>
                  <span className="text-content-secondary">
                    {entry.role} · {entry.areaName}
                  </span>
                  <span className="ml-auto text-content-secondary">
                    {entry.causes.length === 0 ? 'No cause recorded' : entry.causes.join(', ')}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

/**
 * One session: the check, the causes behind it, and who to include.
 *
 * Everyone is selected by default. The common case is briefing the whole
 * group, so the work is deselecting the odd exception rather than
 * ticking fifteen boxes.
 */
const TopicPanel = ({
  topic,
  saving,
  onRecord,
}: {
  topic: Topic;
  saving: boolean;
  onRecord: (personIds: string[]) => void;
}) => {
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const included = topic.people.filter((person) => !excluded.has(person.personId));

  const toggle = (id: string): void => {
    setExcluded((current) => {
      const next = new Set(current);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  return (
    <div className="border-b border-line px-4 py-3 last:border-b-0">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-sm font-bold text-content">{topic.checkLabel}</div>
          <div className="mt-0.5 text-xs text-content-secondary">
            {topic.people.length} {topic.people.length === 1 ? 'person' : 'people'} ·{' '}
            {topic.areaCounts.map((area) => `${area.areaName} ${area.count}`).join(', ')}
          </div>
          {topic.causes.length > 0 && (
            <div className="mt-0.5 text-xs text-content-tertiary">{topic.causes.join(', ')}</div>
          )}
        </div>

        <button
          type="button"
          disabled={saving || included.length === 0}
          onClick={() => onRecord(included.map((person) => person.personId))}
          className="shrink-0 rounded-full bg-pass px-5 py-2 text-xs font-bold text-content-invert disabled:bg-disabled disabled:text-content-secondary"
        >
          {saving
            ? 'Recording…'
            : included.length === 0
              ? 'Nobody selected'
              : `Record session for ${included.length}`}
        </button>
      </div>

      <div className="mt-3 space-y-1.5 border-t border-line pt-3">
        {topic.people.map((person) => {
          const on = !excluded.has(person.personId);
          return (
            <button
              key={person.personId}
              type="button"
              onClick={() => toggle(person.personId)}
              className="flex w-full items-center gap-2.5 text-left text-xs"
            >
              <span
                className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border-2 text-[10px] font-bold ${
                  on ? 'border-pass bg-pass text-content-invert' : 'border-line text-transparent'
                }`}
                aria-hidden="true"
              >
                ✓
              </span>
              <span className={on ? 'font-bold text-content' : 'text-content-secondary'}>
                {person.personName}
              </span>
              <span className="text-content-secondary">
                {person.role} · {person.areaName}
              </span>
              <span
                className={`ml-auto rounded px-2 py-0.5 text-[11px] font-bold ${
                  person.count > 1 ? 'bg-fail-soft text-fail' : 'text-content-secondary'
                }`}
              >
                {person.count === 1 ? 'once' : `${person.count} times`}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};


/* ------------------------------- causes ------------------------------- */

const CATEGORY_OPTIONS = ['supply', 'standards', 'wear', 'equipment', 'behaviour', 'other'];

/**
 * "What was done" options. Optional for the inspector, but this is the
 * field that tells a held van from a fixed one, so the list is worth
 * keeping short and unambiguous.
 */
const ActionsPanel = ({
  actions,
  busy,
  onCall,
}: {
  actions: CheckAction[];
  busy: boolean;
  onCall: CallFn;
}) => {
  const [label, setLabel] = useState('');

  const add = async (): Promise<void> => {
    const ok = await onCall('/api/admin/actions', 'POST', {
      label,
      sortOrder: actions.length + 1,
    });
    if (ok) {
      setLabel('');
    }
  };

  return (
    <div className="rounded-xl border border-line bg-surface-card p-4">
      <h2 className="text-sm font-bold text-content">What was done</h2>
      <p className="mt-0.5 text-xs text-content-secondary">
        One list for every check. Optional for the inspector, but it is what separates a van
        that was fixed from one that was only reported.
      </p>

      <div className="mt-3 flex flex-wrap items-end gap-3">
        <Field label="Action">
          <input
            value={label}
            onChange={(event) => setLabel(event.target.value)}
            placeholder="Escalated to fleet manager"
            className={inputClass}
          />
        </Field>
        <button
          type="button"
          onClick={() => void add()}
          disabled={busy}
          className="rounded-full bg-brand-action px-6 py-2.5 text-sm font-bold text-content-invert disabled:bg-disabled disabled:text-content-secondary"
        >
          Add
        </button>
      </div>

      <div className="mt-3 overflow-hidden rounded-sm border border-line">
        {actions.map((action) => (
          <div
            key={action.id}
            className="flex items-center justify-between gap-3 border-b border-line px-3 py-2.5 last:border-b-0"
          >
            <span className="text-sm font-bold text-content">
              {action.label}
              {!action.active && (
                <span className="ml-2 rounded bg-line px-2 py-0.5 text-[10px] font-bold text-content-secondary">
                  INACTIVE
                </span>
              )}
            </span>
            <ActiveToggle
              entity="actions"
              id={action.id}
              label={action.label}
              active={action.active}
              busy={busy}
              onCall={onCall}
            />
          </div>
        ))}
        {actions.length === 0 && (
          <p className="p-4 text-center text-sm text-content-secondary">
            No actions configured. The question will not appear to inspectors.
          </p>
        )}
      </div>
    </div>
  );
};

/**
 * The two option lists an inspector taps when a check fails. Causes are
 * per check; actions are global, because "reported to workshop" means
 * the same thing whichever check failed.
 */
/**
 * Actions are global, so they sit above the per check cause lists.
 * Deleting one is refused once it has been recorded on a failure, the
 * same rule as everywhere else: it would take history with it.
 */
const OptionsTab = ({
  causes,
  actions,
  checkItems,
  busy,
  onCall,
}: {
  causes: CheckCause[];
  actions: CheckAction[];
  checkItems: CheckItem[];
  busy: boolean;
  onCall: CallFn;
}) => {
  const [checkItemId, setCheckItemId] = useState(checkItems[0]?.id ?? '');
  const [label, setLabel] = useState('');
  const [category, setCategory] = useState('standards');
  const [search, setSearch] = useState('');

  const add = async (): Promise<void> => {
    const siblings = causes.filter((cause) => cause.checkItemId === checkItemId);
    const ok = await onCall('/api/admin/causes', 'POST', {
      checkItemId,
      label,
      category,
      sortOrder: siblings.length + 1,
    });
    if (ok) {
      setLabel('');
    }
  };

  return (
    <div className="space-y-4">
      <ActionsPanel actions={actions} busy={busy} onCall={onCall} />

      <Panel title="Add a cause">
        <p className="mb-3 text-xs text-content-secondary">
          These are the options an inspector taps when a check fails. The category is never shown
          to them: it is what lets a report tell a stores problem from a training one.
        </p>
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Check">
            <select
              value={checkItemId}
              onChange={(event) => setCheckItemId(event.target.value)}
              className={inputClass}
            >
              {checkItems.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Cause">
            <input
              value={label}
              onChange={(event) => setLabel(event.target.value)}
              placeholder="Missing gloves"
              className={inputClass}
            />
          </Field>
          <Field label="Category">
            <select
              value={category}
              onChange={(event) => setCategory(event.target.value)}
              className={inputClass}
            >
              {CATEGORY_OPTIONS.map((option) => (
                <option key={option} value={option}>
                  {CATEGORY_LABELS[option] ?? option}
                </option>
              ))}
            </select>
          </Field>
          <button
            type="button"
            onClick={() => void add()}
            disabled={busy}
            className="rounded-full bg-brand-action px-6 py-2.5 text-sm font-bold text-content-invert disabled:bg-disabled disabled:text-content-secondary"
          >
            Add
          </button>
        </div>
      </Panel>

      <SearchBox
        value={search}
        onChange={setSearch}
        placeholder="Search causes"
        count={causes.filter((cause) => matches(search, cause.label, cause.category)).length}
        total={causes.length}
      />

      {checkItems.map((item) => {
        const forItem = causes.filter(
          (cause) =>
            cause.checkItemId === item.id && matches(search, cause.label, cause.category, item.label),
        );
        if (forItem.length === 0) {
          return null;
        }
        return (
          <div key={item.id} className="overflow-hidden rounded-xl border border-line bg-surface-card">
            <div className="border-b border-line px-4 py-2.5 text-xs font-bold uppercase tracking-wide text-content-secondary">
              {item.label}
            </div>
            {forItem.map((cause) => (
              <div
                key={cause.id}
                className="flex items-center justify-between gap-3 border-b border-line px-4 py-2.5 last:border-b-0"
              >
                <div className="min-w-0">
                  <span className="text-sm font-bold text-content">{cause.label}</span>
                  <span className="ml-2 rounded-full bg-surface-page px-2 py-0.5 text-[10px] font-bold text-content-secondary">
                    {CATEGORY_LABELS[cause.category] ?? cause.category}
                  </span>
                  {!cause.active && (
                    <span className="ml-2 rounded bg-line px-2 py-0.5 text-[10px] font-bold text-content-secondary">
                      INACTIVE
                    </span>
                  )}
                </div>
                <ActiveToggle
                  entity="causes"
                  id={cause.id}
                  label={cause.label}
                  active={cause.active}
                  busy={busy}
                  onCall={onCall}
                />
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
};

/* -------------------------------- areas -------------------------------- */

const AreasTab = ({
  areas,
  busy,
  isAdmin,
  onCall,
}: {
  areas: Area[];
  busy: boolean;
  isAdmin: boolean;
  onCall: CallFn;
}) => {
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [search, setSearch] = useState('');

  const add = async (): Promise<void> => {
    const ok = await onCall('/api/admin/areas', 'POST', {
      name,
      code,
      sortOrder: areas.length + 1,
    });
    if (ok) {
      setName('');
      setCode('');
    }
  };

  return (
    <div className="space-y-4">
      {isAdmin && (
        <Panel title="Add an area">
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Name">
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Ras Al Khaimah"
                className={inputClass}
              />
            </Field>
            <Field label="Code">
              <input
                value={code}
                onChange={(event) => setCode(event.target.value.toUpperCase())}
                placeholder="RAK"
                maxLength={4}
                className={`${inputClass} w-24`}
              />
            </Field>
            <button
              type="button"
              onClick={() => void add()}
              disabled={busy}
              className="rounded-lg bg-brand-action px-5 py-2.5 text-sm font-bold text-content-invert disabled:bg-line disabled:text-content-secondary"
            >
              Add
            </button>
          </div>
        </Panel>
      )}

      <SearchBox
        value={search}
        onChange={setSearch}
        placeholder="Search areas"
        count={areas.filter((area) => matches(search, area.name, area.code)).length}
        total={areas.length}
      />

      <div className="overflow-hidden rounded-xl border border-line bg-surface-card">
        {areas
          .filter((area) => matches(search, area.name, area.code))
          .map((area) => (
          <div
            key={area.id}
            className="flex items-center justify-between border-b border-line px-4 py-3 last:border-b-0"
          >
            <div>
              <span className="font-bold text-content">{area.name}</span>
              <span className="ml-2 text-xs text-content-secondary">
{area.code}</span>
              {!area.active && (
                <span className="ml-2 rounded bg-line px-2 py-0.5 text-[10px] font-bold text-content-secondary">
                  INACTIVE
                </span>
              )}
            </div>
            <ActiveToggle
              entity="areas"
              id={area.id}
              label={area.name}
              active={area.active}
              busy={busy}
              onCall={onCall}
            />
          </div>
          ))}
      </div>
    </div>
  );
};

/* -------------------------------- vans -------------------------------- */

const VansTab = ({
  vans,
  areas,
  busy,
  areaName,
  onCall,
  onRefresh,
}: {
  vans: Van[];
  areas: Area[];
  busy: boolean;
  areaName: (id: string | null) => string;
  onCall: CallFn;
  onRefresh: () => void;
}) => {
  const [plate, setPlate] = useState('');
  const [areaId, setAreaId] = useState(areas[0]?.id ?? '');
  const [vehicleType, setVehicleType] = useState<'van' | 'truck'>('van');
  const [search, setSearch] = useState('');

  const add = async (): Promise<void> => {
    const ok = await onCall('/api/admin/vans', 'POST', { plate, areaId, vehicleType });
    if (ok) {
      setPlate('');
    }
  };

  return (
    <div className="space-y-4">
      <BulkImport
        areaNames={areas.filter((area) => area.active).map((area) => area.name)}
        samplePlate={vans[0]?.plate ?? 'DXB-12345'}
        onImported={onRefresh}
      />

      <Panel title="Add a vehicle">
        <p className="mb-3 text-xs text-content-secondary">
          All vehicles run 0 to 5 &deg;C. Transfer trucks skip the plastic curtain and floor mat
          checks. Scanning fills the plate in for you, check it before saving.
        </p>
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Plate">
            <input
              value={plate}
              onChange={(event) => setPlate(event.target.value.toUpperCase())}
              placeholder="DXB-4025"
              className={inputClass}
            />
          </Field>
          <Field label="Area">
            <select
              value={areaId}
              onChange={(event) => setAreaId(event.target.value)}
              className={inputClass}
            >
              {areas.map((area) => (
                <option key={area.id} value={area.id}>
                  {area.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Type">
            <select
              value={vehicleType}
              onChange={(event) => setVehicleType(event.target.value === 'truck' ? 'truck' : 'van')}
              className={inputClass}
            >
              <option value="van">Delivery van</option>
              <option value="truck">Transfer truck</option>
            </select>
          </Field>
          <div className="self-end">
            <PlateScanner
              onDetected={(reading: PlateReading) => {
                setPlate(reading.best);
                const match = areas.find((area) => area.code === reading.emirateCode);
                if (match !== undefined) {
                  setAreaId(match.id);
                }
              }}
              onPick={setPlate}
            />
          </div>
          <button
            type="button"
            onClick={() => void add()}
            disabled={busy}
            className="rounded-full bg-brand-action px-6 py-2.5 text-sm font-bold text-content-invert disabled:bg-disabled disabled:text-content-secondary"
          >
            Add
          </button>
        </div>
      </Panel>

      <SearchBox
        value={search}
        onChange={setSearch}
        placeholder="Search by plate or area"
        count={vans.filter((van) => matches(search, van.plate, areaName(van.areaId))).length}
        total={vans.length}
      />

      <div className="overflow-hidden rounded-xl border border-line bg-surface-card">
        {vans
          .filter((van) => matches(search, van.plate, areaName(van.areaId)))
          .map((van) => (
          <VanRow
            key={van.id}
            van={van}
            areas={areas}
            areaName={areaName}
            busy={busy}
            onCall={onCall}
          />
        ))}
      </div>
    </div>
  );
};

/**
 * A van row that opens into an edit form in place.
 *
 * Correcting a plate by deleting and re-adding would detach the van from
 * its own history, so a typo needs a real edit path.
 */
const VanRow = ({
  van,
  areas,
  areaName,
  busy,
  onCall,
}: {
  van: Van;
  areas: Area[];
  areaName: (id: string | null) => string;
  busy: boolean;
  onCall: CallFn;
}) => {
  const [editing, setEditing] = useState(false);
  const [plate, setPlate] = useState(van.plate);
  const [areaId, setAreaId] = useState(van.areaId ?? areas[0]?.id ?? '');
  const [vehicleType, setVehicleType] = useState<'van' | 'truck'>(van.vehicleType);

  const save = async (): Promise<void> => {
    const ok = await onCall('/api/admin/vans', 'PATCH', {
      id: van.id,
      plate,
      areaId,
      vehicleType,
    });
    if (ok) {
      setEditing(false);
    }
  };

  if (editing) {
    return (
      <div className="border-b border-line bg-surface-page px-4 py-3 last:border-b-0">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Plate">
            <input
              value={plate}
              onChange={(event) => setPlate(event.target.value.toUpperCase())}
              className={inputClass}
            />
          </Field>
          <Field label="Area">
            <select
              value={areaId}
              onChange={(event) => setAreaId(event.target.value)}
              className={inputClass}
            >
              {areas.map((area) => (
                <option key={area.id} value={area.id}>
                  {area.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Type">
            <select
              value={vehicleType}
              onChange={(event) => setVehicleType(event.target.value === 'truck' ? 'truck' : 'van')}
              className={inputClass}
            >
              <option value="van">Delivery van</option>
              <option value="truck">Transfer truck</option>
            </select>
          </Field>
          <button
            type="button"
            onClick={() => void save()}
            disabled={busy}
            className="rounded-full bg-brand-action px-6 py-2.5 text-sm font-bold text-content-invert"
          >
            Save
          </button>
          <button
            type="button"
            onClick={() => {
              setPlate(van.plate);
              setAreaId(van.areaId ?? '');
              setVehicleType(van.vehicleType);
              setEditing(false);
            }}
            className="rounded-full border border-line px-5 py-2.5 text-sm font-bold text-content-secondary"
          >
            Cancel
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3 last:border-b-0">
      <div className="min-w-0">
        <span className="font-bold text-content">{van.plate}</span>
        <span
          className={`ml-2 rounded-full px-2 py-0.5 text-[10px] font-bold ${
            van.vehicleType === 'truck' ? 'bg-hold-soft text-hold' : 'bg-brand-light text-brand'
          }`}
        >
          {van.vehicleType === 'truck' ? 'TRUCK' : 'VAN'}
        </span>
        <span className="ml-2 text-xs text-content-secondary">{areaName(van.areaId)}</span>
        {!van.active && (
          <span className="ml-2 rounded bg-line px-2 py-0.5 text-[10px] font-bold text-content-secondary">
            INACTIVE
          </span>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="rounded-full border border-line px-4 py-1.5 text-xs font-bold text-brand"
        >
          Edit
        </button>
        <ActiveToggle
          entity="vans"
          id={van.id}
          label={van.plate}
          active={van.active}
          busy={busy}
          onCall={onCall}
          deletable={!van.active}
        />
      </div>
    </div>
  );
};

/* ------------------------------- drivers ------------------------------- */

const DriversTab = ({
  drivers,
  vans,
  areas,
  busy,
  areaName,
  onCall,
  onRefresh,
}: {
  drivers: Driver[];
  vans: Van[];
  areas: Area[];
  busy: boolean;
  areaName: (id: string | null) => string;
  onCall: CallFn;
  onRefresh: () => void;
}) => {
  const [staffRole, setStaffRole] = useState<'driver' | 'helper'>('driver');
  const [fullName, setFullName] = useState('');
  const [areaId, setAreaId] = useState(areas[0]?.id ?? '');
  const [vanId, setVanId] = useState('');
  const [partnerId, setPartnerId] = useState('');
  const [search, setSearch] = useState('');

  const vansInArea = vans.filter((van) => van.areaId === areaId && van.active);
  const activeDrivers = drivers.filter(
    (person) => person.staffRole === 'driver' && person.active,
  );

  // A driver who already has a helper cannot take another.
  const pairedDriverIds = new Set(
    drivers
      .filter((person) => person.staffRole === 'helper' && person.active)
      .map((person) => person.partnerId),
  );
  const availableDrivers = activeDrivers.filter((person) => !pairedDriverIds.has(person.id));

  const partner = drivers.find((person) => person.id === partnerId);

  const add = async (): Promise<void> => {
    const payload =
      staffRole === 'helper'
        ? {
            staffRole,
            fullName,
            partnerId,
            // Inherited so the pair can never end up on different vans.
            areaId: partner?.areaId ?? null,
            defaultVanId: partner?.defaultVanId ?? null,
          }
        : { staffRole, fullName, areaId, defaultVanId: vanId };

    const ok = await onCall('/api/admin/drivers', 'POST', payload);
    if (ok) {
      setFullName('');
      setVanId('');
      setPartnerId('');
    }
  };

  return (
    <div className="space-y-4">
      <BulkImport
        areaNames={areas.filter((area) => area.active).map((area) => area.name)}
        samplePlate={vans[0]?.plate ?? 'DXB-12345'}
        onImported={onRefresh}
      />

      <Panel title="Add a driver or helper">
        <div className="mb-3 flex gap-2">
          {(['driver', 'helper'] as const).map((role) => (
            <button
              key={role}
              type="button"
              onClick={() => setStaffRole(role)}
              className={`rounded-lg px-4 py-2 text-sm font-bold capitalize ${
                staffRole === role ? 'bg-brand-action text-content-invert' : 'bg-surface-page text-content-secondary'
              }`}
            >
              {role}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <Field label="Name">
            <input
              value={fullName}
              onChange={(event) => setFullName(event.target.value)}
              placeholder="Rashid Al Mansoori"
              className={inputClass}
            />
          </Field>

          {staffRole === 'driver' ? (
            <>
              <Field label="Area">
                <select
                  value={areaId}
                  onChange={(event) => {
                    setAreaId(event.target.value);
                    setVanId('');
                  }}
                  className={inputClass}
                >
                  {areas.map((area) => (
                    <option key={area.id} value={area.id}>
                      {area.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Van">
                <select
                  value={vanId}
                  onChange={(event) => setVanId(event.target.value)}
                  className={inputClass}
                >
                  <option value="">No van yet</option>
                  {vansInArea.map((van) => (
                    <option key={van.id} value={van.id}>
                      {van.plate}
                    </option>
                  ))}
                </select>
              </Field>
            </>
          ) : (
            <Field label="Rides with">
              <select
                value={partnerId}
                onChange={(event) => setPartnerId(event.target.value)}
                className={inputClass}
              >
                <option value="">Choose a driver</option>
                {availableDrivers.map((person) => (
                  <option key={person.id} value={person.id}>
                    {person.fullName} · {areaName(person.areaId)}
                  </option>
                ))}
              </select>
            </Field>
          )}

          <button
            type="button"
            onClick={() => void add()}
            disabled={busy || (staffRole === 'helper' && partnerId === '')}
            className="rounded-lg bg-brand-action px-5 py-2.5 text-sm font-bold text-content-invert disabled:bg-line disabled:text-content-secondary"
          >
            Add
          </button>
        </div>

        {staffRole === 'helper' && (
          <p className="mt-3 text-xs text-content-secondary">
            {availableDrivers.length === 0
              ? 'Every active driver already has a helper. Add a driver first.'
              : 'The helper takes the same van and area as their driver.'}
          </p>
        )}

        {staffRole === 'driver' && vansInArea.length === 0 && (
          <p className="mt-3 text-xs text-content-secondary">
            No active vans in {areaName(areaId)} yet. Add the van first, or leave the driver
            unassigned &mdash; an unassigned driver will not appear in the supervisor&rsquo;s list.
          </p>
        )}
      </Panel>

      <SearchBox
        value={search}
        onChange={setSearch}
        placeholder="Search by name, area or plate"
        count={
          drivers.filter((person) =>
            matches(
              search,
              person.fullName,
              areaName(person.areaId),
              vans.find((van) => van.id === person.defaultVanId)?.plate,
            ),
          ).length
        }
        total={drivers.length}
      />

      <div className="overflow-hidden rounded-xl border border-line bg-surface-card">
        {drivers
          .filter((person) =>
            matches(
              search,
              person.fullName,
              areaName(person.areaId),
              vans.find((van) => van.id === person.defaultVanId)?.plate,
            ),
          )
          .map((person) => (
          <StaffRow
            key={person.id}
            person={person}
            drivers={drivers}
            vans={vans}
            areas={areas}
            areaName={areaName}
            busy={busy}
            onCall={onCall}
          />
        ))}
      </div>
    </div>
  );
};

/**
 * A driver or helper row that opens into an edit form in place.
 *
 * A helper's van and area follow their driver, so those fields are not
 * offered: two places recording the same fact is two places for it to
 * drift.
 */
const StaffRow = ({
  person,
  drivers,
  vans,
  areas,
  areaName,
  busy,
  onCall,
}: {
  person: Driver;
  drivers: Driver[];
  vans: Van[];
  areas: Area[];
  areaName: (id: string | null) => string;
  busy: boolean;
  onCall: CallFn;
}) => {
  const [editing, setEditing] = useState(false);
  const [fullName, setFullName] = useState(person.fullName);
  const [areaId, setAreaId] = useState(person.areaId ?? areas[0]?.id ?? '');
  const [vanId, setVanId] = useState(person.defaultVanId ?? '');
  const [partnerId, setPartnerId] = useState(person.partnerId ?? '');

  const van = vans.find((candidate) => candidate.id === person.defaultVanId);
  const pairedWith = drivers.find((candidate) => candidate.id === person.partnerId);
  const vansInArea = vans.filter((candidate) => candidate.areaId === areaId && candidate.active);
  const availableDrivers = drivers.filter(
    (candidate) => candidate.staffRole === 'driver' && candidate.active,
  );

  const save = async () => {
    const partner = drivers.find((candidate) => candidate.id === partnerId);

    const payload =
      person.staffRole === 'helper'
        ? {
            id: person.id,
            staffRole: 'helper',
            fullName,
            partnerId,
            areaId: partner?.areaId ?? null,
            defaultVanId: partner?.defaultVanId ?? null,
          }
        : {
            id: person.id,
            staffRole: 'driver',
            fullName,
            areaId,
            defaultVanId: vanId === '' ? null : vanId,
          };

    const ok = await onCall('/api/admin/drivers', 'PATCH', payload);
    if (ok) {
      setEditing(false);
    }
  };

  if (editing) {
    return (
      <div className="border-b border-line bg-surface-page px-4 py-3 last:border-b-0">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Name">
            <input
              value={fullName}
              onChange={(event) => setFullName(event.target.value)}
              className={inputClass}
            />
          </Field>

          {person.staffRole === 'helper' ? (
            <Field label="Rides with">
              <select
                value={partnerId}
                onChange={(event) => setPartnerId(event.target.value)}
                className={inputClass}
              >
                {availableDrivers.map((candidate) => (
                  <option key={candidate.id} value={candidate.id}>
                    {candidate.fullName}
                  </option>
                ))}
              </select>
            </Field>
          ) : (
            <>
              <Field label="Area">
                <select
                  value={areaId}
                  onChange={(event) => {
                    setAreaId(event.target.value);
                    setVanId('');
                  }}
                  className={inputClass}
                >
                  {areas.map((area) => (
                    <option key={area.id} value={area.id}>
                      {area.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Van">
                <select
                  value={vanId}
                  onChange={(event) => setVanId(event.target.value)}
                  className={inputClass}
                >
                  <option value="">No van</option>
                  {vansInArea.map((candidate) => (
                    <option key={candidate.id} value={candidate.id}>
                      {candidate.plate}
                    </option>
                  ))}
                </select>
              </Field>
            </>
          )}

          <button
            type="button"
            onClick={() => void save()}
            disabled={busy}
            className="rounded-full bg-brand-action px-6 py-2.5 text-sm font-bold text-content-invert"
          >
            Save
          </button>
          <button
            type="button"
            onClick={() => {
              setFullName(person.fullName);
              setAreaId(person.areaId ?? '');
              setVanId(person.defaultVanId ?? '');
              setPartnerId(person.partnerId ?? '');
              setEditing(false);
            }}
            className="rounded-full border border-line px-5 py-2.5 text-sm font-bold text-content-secondary"
          >
            Cancel
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3 last:border-b-0">
      <div className="min-w-0">
        <span className="font-bold text-content">{person.fullName}</span>
        <span
          className={`ml-2 rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
            person.staffRole === 'helper'
              ? 'bg-surface-page text-content-secondary'
              : 'bg-brand-light text-brand'
          }`}
        >
          {person.staffRole}
        </span>
        <span className="ml-2 text-xs text-content-secondary">
          {areaName(person.areaId)} ·{' '}
          {van === undefined ? <span className="text-hold">no van assigned</span> : van.plate}
          {pairedWith !== undefined && ` · with ${pairedWith.fullName}`}
        </span>
        {!person.active && (
          <span className="ml-2 rounded bg-line px-2 py-0.5 text-[10px] font-bold text-content-secondary">
            INACTIVE
          </span>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="rounded-full border border-line px-4 py-1.5 text-xs font-bold text-brand"
        >
          Edit
        </button>
        <ActiveToggle
          entity="drivers"
          id={person.id}
          label={person.fullName}
          active={person.active}
          busy={busy}
          onCall={onCall}
        />
      </div>
    </div>
  );
};
