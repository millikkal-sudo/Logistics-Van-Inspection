'use client';

import { useMemo, useRef, useState } from 'react';
import { CaloMark } from './CaloMark';
import { uploadPhoto } from '@/lib/supabaseBrowser';
import type { FleetEntry } from '@/lib/fleetRepository';
import type { OpenItem } from '@/lib/openItems';
import {
  resolveStatus,
  type Area,
  type CheckAnswer,
  type Driver,
  type CheckAction,
  type CheckCause,
  type CheckItem,
  type InspectionStatus,
  type InspectionSummary,
  type Profile,
  type TrainingFlag,
} from '@/lib/types';

type Answer = {
  passed?: boolean;
  numericValue?: number;
  note?: string;
  causeId?: string;
  actionId?: string;
  photoKey?: string;
  photoPreview?: string;
  uploading?: boolean;
};

type Outcome = {
  status: InspectionStatus;
  plate: string;
  failedItems: string[];
  time: string;
};

type Screen = 'areas' | 'vans' | 'check' | 'outcome' | 'report';

/** The shift report send, shared by the area list and the report screen. */
type SlackSend = {
  sending: boolean;
  sent: boolean;
  note: string;
  error: string | null;
  photoCount: number;
  onNote: (value: string) => void;
  onSend: () => void;
};

const STATUS_META: Record<InspectionStatus, { label: string; text: string; bg: string; solid: string }> = {
  compliant: { label: 'Cleared', text: 'text-pass', bg: 'bg-pass-soft', solid: 'bg-pass' },
  noncompliant: { label: 'Non-compliant', text: 'text-fail', bg: 'bg-fail-soft', solid: 'bg-fail' },
  // Retired. Kept so historic records still render.
  action_required: {
    label: 'Non-compliant',
    text: 'text-fail',
    bg: 'bg-fail-soft',
    solid: 'bg-fail',
  },
};

const TRAINING_CHOICES: { value: TrainingFlag; label: string }[] = [
  { value: 'none', label: 'No, all fine' },
  { value: 'driver', label: 'Driver' },
  { value: 'helper', label: 'Helper' },
  { value: 'both', label: 'Both' },
];

const clockTime = (): string =>
  new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

type Props = {
  profile: Profile;
  areas: Area[];
  fleet: FleetEntry[];
  checkItems: CheckItem[];
  causes: CheckCause[];
  actions: CheckAction[];
  initialToday: InspectionSummary[];
  /** Failures not yet passed again. Shown before she starts, not after. */
  openItems: OpenItem[];
  /**
   * Anyone still working through onboarding, with where they are. A
   * note for the inspector, never a block.
   */
  onboarding: { name: string; status: string }[];
  /** Everyone on the system, for recording who is actually on a van. */
  people: Driver[];
  /** "Morning", "Evening", "Early morning". Resolved from the clock. */
  shiftLabel: string;
  canManage: boolean;
};

export const VanCheckApp = ({
  profile,
  areas,
  fleet,
  checkItems,
  causes,
  actions,
  initialToday,
  openItems,
  onboarding,
  people,
  shiftLabel,
  canManage,
}: Props) => {
  const [screen, setScreen] = useState<Screen>('areas');
  const [area, setArea] = useState<Area | null>(null);
  const [today, setToday] = useState<InspectionSummary[]>(initialToday);
  const [van, setVan] = useState<FleetEntry | null>(null);
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const [temp, setTemp] = useState('');
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [query, setQuery] = useState('');

  /**
   * Who is actually on the van right now.
   *
   * Starts from the standing assignment and can be changed without
   * touching it. The inspector cannot know whether a swap is cover for
   * a sick day or a permanent handover, and should not have to: she
   * records who is there, and the dashboard works out what it means
   * once a pattern exists.
   */
  const [crew, setCrew] = useState<{ driverId: string; helperId: string | null } | null>(null);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [sendNote, setSendNote] = useState('');
  const [sendError, setSendError] = useState<string | null>(null);
  const [photoCount, setPhotoCount] = useState(0);

  /**
   * Always covers the whole shift, whichever screen it is pressed from.
   * One send at the end of a round beats remembering to send per area.
   */
  const sendToSlack = async (): Promise<void> => {
    setSending(true);
    setSendError(null);
    try {
      const response = await fetch('/api/reports/slack', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ note: sendNote }),
      });
      const body: unknown = await response.json();

      if (!response.ok) {
        setSendError(
          typeof body === 'object' && body !== null && 'error' in body
            ? String((body as { error: unknown }).error)
            : 'Could not send the report',
        );
        return;
      }

      setPhotoCount(
        typeof body === 'object' && body !== null && 'photoCount' in body
          ? Number((body as { photoCount: unknown }).photoCount)
          : 0,
      );
      setSent(true);
    } catch {
      setSendError('Could not reach the server');
    } finally {
      setSending(false);
    }
  };

  const slack = {
    sending,
    sent,
    note: sendNote,
    error: sendError,
    photoCount,
    onNote: setSendNote,
    onSend: () => void sendToSlack(),
  };
  const [notes, setNotes] = useState('');
  const [training, setTraining] = useState<TrainingFlag>('none');

  // Only the checks that apply to this vehicle. A truck has no plastic
  // curtains or floor mats, so showing them would make it unsubmittable.
  const applicable = useMemo(
    () =>
      van === null
        ? checkItems
        : checkItems.filter((item) => item.vehicleTypes.includes(van.vehicleType)),
    [checkItems, van],
  );

  const tempItem = applicable.find((item) => item.inputType === 'temperature');
  const tempMin = van?.tempMinC ?? 0;
  const tempMax = van?.tempMaxC ?? 5;

  const tempValue = useMemo(() => {
    const parsed = Number.parseFloat(temp);
    return temp === '' || Number.isNaN(parsed) ? null : parsed;
  }, [temp]);

  const tempOk = tempValue !== null && tempValue >= tempMin && tempValue <= tempMax;

  const merged = useMemo((): Record<string, Answer> => {
    const next = { ...answers };
    if (tempItem !== undefined && tempValue !== null) {
      next[tempItem.code] = { ...next[tempItem.code], passed: tempOk, numericValue: tempValue };
    }
    return next;
  }, [answers, tempItem, tempValue, tempOk]);

  const answeredCount = applicable.filter((item) => merged[item.code]?.passed !== undefined).length;
  const failures = applicable.filter((item) => merged[item.code]?.passed === false);
  // Only the cause blocks a submission, and only where the check has
  // options configured. Photo, action and note are optional.
  const incomplete = failures.filter((item) => {
    const answer = merged[item.code];
    const causeNeeded = causes.some((cause) => cause.checkItemId === item.id);
    return causeNeeded && answer?.causeId === undefined;
  });
  // Against `applicable`, not `checkItems`. Comparing to the full list
  // meant a truck could never be ready: five answers can never equal the
  // seven checks a van has.
  const uploading = applicable.some((item) => merged[item.code]?.uploading === true);
  const ready = answeredCount === applicable.length && incomplete.length === 0 && !uploading;

  // A disabled button with no explanation is unusable at 06:30. Whatever
  // is blocking the submission is spelled out under it.
  const blockers: string[] = [];
  if (answeredCount < applicable.length) {
    const remaining = applicable.filter((item) => merged[item.code]?.passed === undefined);
    blockers.push(`Not checked yet: ${remaining.map((item) => item.label).join(', ')}`);
  }
  for (const item of incomplete) {
    blockers.push(`${item.label}: pick what caused it`);
  }
  if (uploading) {
    blockers.push('A photo is still uploading');
  }

  const patch = (code: string, values: Answer): void => {
    setAnswers((current) => ({ ...current, [code]: { ...current[code], ...values } }));
  };

  const startVan = (entry: FleetEntry): void => {
    setVan(entry);
    setAnswers({});
    setTemp('');
    setNotes('');
    setTraining('none');
    setError(null);
    setCrew(null);
    // A new check means the round has moved on, so the report can be
    // sent again rather than staying stuck on "Report sent".
    setSent(false);
    setScreen('check');
  };

  const pressKey = (key: string): void => {
    if (key === 'del') {
      setTemp((value) => value.slice(0, -1));
      return;
    }
    if (key === '.' && temp.includes('.')) {
      return;
    }
    if (temp.replace('.', '').length >= 4) {
      return;
    }
    setTemp((value) => value + key);
  };

  const submit = async (): Promise<void> => {
    if (van === null) {
      return;
    }
    setSaving(true);
    setError(null);

    const payload: CheckAnswer[] = applicable.map((item) => {
      const answer = merged[item.code] ?? {};
      return {
        checkItemCode: item.code,
        passed: answer.passed === true,
        numericValue: answer.numericValue,
        note: answer.note,
        causeId: answer.causeId,
        actionId: answer.actionId,
        photoKey: answer.photoKey,
      };
    });

    try {
      const response = await fetch('/api/inspections', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          vanId: van.vanId,
          driverId: crew?.driverId ?? van.driverId,
          helperId: (crew === null ? van.helperId : crew.helperId) ?? undefined,
          areaId: area?.id,
          notes: notes.trim() === '' ? undefined : notes.trim(),
          trainingFlag: training,
          answers: payload,
        }),
      });

      if (!response.ok) {
        const body: unknown = await response.json();
        const message =
          typeof body === 'object' && body !== null && 'error' in body
            ? String((body as { error: unknown }).error)
            : 'Could not save the check';
        throw new Error(message);
      }

      const status = resolveStatus(payload);

      // The names behind the chosen ids, for the row that appears
      // immediately rather than after a refresh.
      const chosenDriver = people.find((person) => person.id === (crew?.driverId ?? van.driverId));
      const chosenHelperId = crew === null ? van.helperId : crew.helperId;
      const crewNames = {
        driverName: chosenDriver?.fullName ?? van.driverName,
        helperName:
          chosenHelperId === null
            ? null
            : (people.find((person) => person.id === chosenHelperId)?.fullName ??
              van.helperName),
      };
      const time = clockTime();

      setOutcome({
        status,
        plate: van.plate,
        failedItems: failures.map((item) => item.label),
        time,
      });
      setToday((current) => [
        ...current,
        {
          id: `${van.vanId}-${time}`,
          performedAt: new Date().toISOString(),
          plate: van.plate,
          vehicleType: van.vehicleType,
          areaName: area?.name ?? 'Unassigned',
          driverName: crewNames.driverName,
          helperName: crewNames.helperName,
          inspectorName: profile.fullName,
          status,
          dispatchBlocked: false,
          failedCount: failures.length,
          tempReadingC: tempValue,
          notes: notes.trim() === '' ? null : notes.trim(),
          driverId: crew?.driverId ?? van.driverId,
          helperId: crew === null ? van.helperId : crew.helperId,
          trainingFlag: training,
        },
      ]);
      setScreen('outcome');
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : 'Could not save the check');
    } finally {
      setSaving(false);
    }
  };

  const checkedPlates = new Map(today.map((record) => [record.plate, record.status]));

  return (
    <div className="flex min-h-screen items-start justify-center px-3 py-6">
      <div className="w-full max-w-md overflow-hidden rounded-lg bg-surface-page shadow-3">
        {screen === 'areas' && (
          <AreaList
            profile={profile}
            shiftLabel={shiftLabel}
            openItems={openItems}
            areas={areas}
            fleet={fleet}
            today={today}
            slack={slack}
            canManage={canManage}
            onPick={(picked) => {
              setArea(picked);
              setScreen('vans');
            }}
          />
        )}

        {screen === 'vans' && area !== null && (
          <VanList
            profile={profile}
            area={area}
            fleet={fleet.filter((entry) => entry.areaId === area.id)}
            openItems={openItems}
            onboarding={onboarding}
            checkedPlates={checkedPlates}
            query={query}
            onQuery={setQuery}
            onPick={startVan}
            onReport={() => setScreen('report')}
            onBack={() => {
              setArea(null);
              setScreen('areas');
            }}
          />
        )}

        {screen === 'check' && van !== null && (
          <Checklist
            van={van}
            checkItems={applicable}
            answers={merged}
            temp={temp}
            tempOk={tempOk}
            tempValue={tempValue}
            tempMin={tempMin}
            tempMax={tempMax}
            shiftLabel={shiftLabel}
            causes={causes}
            actions={actions}
            notes={notes}
            onNotes={setNotes}
            training={training}
            onTraining={setTraining}
            hasHelper={van.helperName !== null}
            error={error}
            saving={saving}
            ready={ready}
            blockers={blockers}
            answeredCount={answeredCount}
            incompleteCount={incomplete.length}
            uploading={uploading}
            onKey={pressKey}
            onPatch={patch}
            onBack={() => setScreen('vans')}
            onSubmit={() => void submit()}
            onError={setError}
            openItems={openItems.filter((item) => item.vanId === van.vanId)}
            people={people}
            crew={crew}
            onCrew={setCrew}
            onCorrected={(plate, driverName) =>
              setVan((current) =>
                current === null ? null : { ...current, plate, driverName },
              )
            }
          />
        )}

        {screen === 'outcome' && outcome !== null && (
          <OutcomeView
            outcome={outcome}
            inspectorName={profile.fullName}
            onNext={() => {
              setVan(null);
              setScreen('vans');
            }}
          />
        )}

        {screen === 'report' && (
          <Report
            today={today}
            area={area}
            slack={slack}
            inspectorName={profile.fullName}
            shiftLabel={shiftLabel}
            tempMin={tempMin}
            tempMax={tempMax}
            onBack={() => setScreen(area === null ? 'areas' : 'vans')}
          />
        )}
      </div>
    </div>
  );
};

/* ------------------------------ header ------------------------------ */

const Header = ({
  eyebrow,
  title,
  sub,
  onBack,
  children,
}: {
  eyebrow: string;
  title: string;
  sub: string;
  onBack?: () => void;
  children?: React.ReactNode;
}) => (
  <header className="bg-brand-bold px-5 pb-5 pt-5">
    <div className="mb-4 flex items-center justify-between">
      <CaloMark invert />
      <span className="text-[10px] font-bold uppercase tracking-[0.16em] text-content-invert-tertiary">
        Van check
      </span>
    </div>
    <div className="flex items-start gap-3">
      {onBack !== undefined && (
        <button
          type="button"
          onClick={onBack}
          aria-label="Go back"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-invert-subtle text-lg text-content-invert"
        >
          ←
        </button>
      )}
      <div className="min-w-0">
        <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-content-invert-secondary">
          {eyebrow}
        </div>
        <h1 className="truncate text-xl font-bold leading-tight text-content-invert">{title}</h1>
        <div className="truncate text-xs text-content-invert-secondary">{sub}</div>
        {children}
      </div>
    </div>
  </header>
);

/**
 * The report goes to the whole operations channel and becomes part of
 * the record, so it asks for a declaration first.
 *
 * Two purposes: it stops an accidental send, and it puts the inspector's
 * name behind the numbers. A report nobody has to stand behind is a
 * report nobody reads carefully before sending.
 */
const SlackPanel = ({
  slack,
  areasVisited,
  shiftLabel,
  inspectorName,
  vehicleCount,
}: {
  slack: SlackSend;
  areasVisited: string[];
  shiftLabel: string;
  inspectorName: string;
  vehicleCount: number;
}) => {
  const [declared, setDeclared] = useState(false);

  return (
  <div className="rounded-xl border border-line bg-surface-card p-4">
    <div className="text-sm font-bold text-content">
      Send {shiftLabel.toLowerCase()} report to Slack
    </div>
    <div className="mt-0.5 text-xs text-content-secondary">
      Everything checked this shift: {areasVisited.join(', ')}.
    </div>

    <textarea
      value={slack.note}
      onChange={(event) => slack.onNote(event.target.value)}
      rows={2}
      placeholder="How did the round go? (optional)"
      disabled={slack.sent}
      className="mt-3 w-full resize-none rounded-lg border border-line bg-surface-page p-3 text-sm text-content outline-none disabled:opacity-60"
    />

    {!slack.sent && (
      <button
        type="button"
        onClick={() => setDeclared(!declared)}
        className="mt-3 flex w-full items-start gap-3 rounded-lg border border-line bg-surface-page p-3 text-left"
      >
        <span
          className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border-2 text-xs font-bold ${
            declared
              ? 'border-brand bg-brand-action text-content-invert'
              : 'border-line bg-surface-card text-transparent'
          }`}
          aria-hidden="true"
        >
          ✓
        </span>
        <span className="text-xs leading-relaxed text-content-secondary">
          I confirm that I, <span className="font-bold text-content">{inspectorName}</span>,
          carried out {vehicleCount} inspection{vehicleCount === 1 ? '' : 's'} this shift, and
          that the readings, causes and photographs recorded are accurate.
        </span>
      </button>
    )}

    {slack.error !== null && (
      <div className="mt-2 rounded-lg bg-fail-soft p-3 text-sm font-medium text-fail">
        {slack.error}
      </div>
    )}

    <button
      type="button"
      onClick={slack.onSend}
      disabled={slack.sending || slack.sent || !declared}
      className="mt-3 w-full rounded-full bg-brand-action py-4 text-sm font-bold text-content-invert disabled:bg-disabled disabled:text-content-secondary"
    >
      {slack.sent
        ? 'Report sent'
        : slack.sending
          ? 'Sending…'
          : declared
            ? 'Send report to Slack'
            : 'Confirm the declaration to send'}
    </button>

    {slack.sent && (
      <p className="mt-2 text-center text-xs text-content-secondary">
        Posted with {slack.photoCount} photo{slack.photoCount === 1 ? '' : 's'}.
      </p>
    )}
  </div>
  );
};

const Chip = ({ status }: { status: InspectionStatus }) => {
  const meta = STATUS_META[status];
  return (
    <span className={`whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-bold ${meta.bg} ${meta.text}`}>
      {meta.label}
    </span>
  );
};

/* ----------------------------- area list ----------------------------- */

const AreaList = ({
  profile,
  shiftLabel,
  openItems,
  areas,
  fleet,
  today,
  slack,
  canManage,
  onPick,
}: {
  profile: Profile;
  shiftLabel: string;
  openItems: OpenItem[];
  areas: Area[];
  fleet: FleetEntry[];
  today: InspectionSummary[];
  slack: SlackSend;
  canManage: boolean;
  onPick: (area: Area) => void;
}) => {
  // States the position before the list, the way the Calo home page
  // leads with one line rather than opening on a grid. At 06:30 the
  // useful question is what is left, not what exists.
  const failures = today.filter((record) => record.status !== 'compliant').length;
  const openHere = openItems.length;

  const headline =
    today.length === 0
      ? 'Nothing checked yet.'
      : failures === 0
        ? 'Everything clear so far.'
        : `${failures} vehicle${failures === 1 ? '' : 's'} to close out.`;

  return (
  <div>
    <Header
      eyebrow={`${shiftLabel} shift · ${profile.fullName}`}
      title="Which area?"
      sub={`${today.length} checked across the UAE this shift`}
    />
    <div className="space-y-3 p-4">
      <div className="rounded-2xl border border-line bg-surface-card p-4">
        <p className="text-xl font-black leading-tight tracking-tight text-content">
          {headline}
        </p>
        <p className="mt-1 text-xs text-content-secondary">
          {today.length === 0
            ? 'Pick an area below to start the round.'
            : `${today.length - failures} of ${today.length} cleared this shift.`}
          {openHere > 0 &&
            ` ${openHere} item${openHere === 1 ? '' : 's'} still open from earlier rounds.`}
        </p>
      </div>

      {areas.map((area) => {
        const vansHere = fleet.filter((entry) => entry.areaId === area.id).length;
        const doneHere = today.filter((record) => record.areaName === area.name).length;
        const allDone = vansHere > 0 && doneHere >= vansHere;

        return (
          <button
            key={area.id}
            type="button"
            onClick={() => onPick(area)}
            disabled={vansHere === 0}
            className="flex w-full items-center gap-3 rounded-2xl border border-line bg-surface-card p-4 text-left active:scale-[0.98] disabled:opacity-50 disabled:active:scale-100"
          >
            <div
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-xs font-bold text-content-invert ${
                allDone ? 'bg-pass' : 'bg-brand'
              }`}
            >
              {area.code}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-bold text-content">{area.name}</div>
              <div className="text-xs text-content-secondary">
                {vansHere === 0 ? 'No vehicles assigned yet' : `${doneHere} of ${vansHere} checked`}
              </div>
              {(() => {
                // Shown before she picks, so the area with outstanding
                // work is visible at the point the choice is made.
                const open = openItems.filter((item) => item.areaId === area.id);
                if (open.length === 0) {
                  return null;
                }
                const oldest = open[0];
                return (
                  <div className="text-xs font-bold text-hold">
                    {open.length} open from{' '}
                    {new Date(oldest?.failedAt ?? '').toLocaleDateString('en-GB', {
                      day: 'numeric',
                      month: 'long',
                    })}
                  </div>
                );
              })()}
            </div>
            {vansHere > 0 && <span className="text-lg text-brand">›</span>}
          </button>
        );
      })}

      {today.length > 0 && (
        <SlackPanel
          slack={slack}
          areasVisited={[...new Set(today.map((record) => record.areaName))].sort()}
          shiftLabel={shiftLabel}
          inspectorName={profile.fullName}
          vehicleCount={today.length}
        />
      )}

      {canManage && (
        <a
          href="/admin"
          className="block w-full rounded-xl border border-line bg-surface-card py-3.5 text-center text-sm font-bold text-brand"
        >
          Manager dashboard
        </a>
      )}
    </div>
  </div>
  );
};

/* ----------------------------- van list ----------------------------- */

const VanList = ({
  profile,
  area,
  fleet,
  openItems,
  onboarding,
  checkedPlates,
  query,
  onQuery,
  onPick,
  onReport,
  onBack,
}: {
  profile: Profile;
  area: Area;
  fleet: FleetEntry[];
  openItems: OpenItem[];
  onboarding: { name: string; status: string }[];
  checkedPlates: Map<string, InspectionStatus>;
  query: string;
  onQuery: (value: string) => void;
  onPick: (entry: FleetEntry) => void;
  onReport: () => void;
  onBack: () => void;
}) => {
  const term = query.toLowerCase();
  const visible = fleet.filter(
    (entry) =>
      entry.plate.toLowerCase().includes(term) || entry.driverName.toLowerCase().includes(term),
  );

  const due = visible;

  const row = (entry: FleetEntry, dimmed: boolean): React.ReactNode => {
    const done = checkedPlates.get(entry.plate);
    const open = openItems.filter((item) => item.vanId === entry.vanId);
    // Where this crew is in onboarding, if they are still in it. Day 3
    // of 7 on the fleet is expected and fine; the inspector just needs
    // to know who she is talking to.
    const inTraining = [entry.driverName, entry.helperName].flatMap((name) => {
      const match = onboarding.find((person) => person.name === name);
      return match === undefined ? [] : [`${match.name}: ${match.status.toLowerCase()}`];
    });
    return (
      <div key={entry.vanId}>
        <button
          type="button"
          onClick={() => onPick(entry)}
          disabled={done !== undefined}
          className={`flex w-full items-center gap-3 rounded-xl border bg-surface-card p-4 text-left active:scale-[0.98] disabled:opacity-60 disabled:active:scale-100 ${
            open.length > 0 && done === undefined
              ? 'border-line border-l-4 border-l-hold'
              : 'border-line'
          } ${dimmed ? 'opacity-60' : ''}`}
        >
          <div
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-bold ${
              done === undefined && !dimmed
                ? 'bg-brand-light text-brand'
                : 'bg-surface-page text-content-secondary'
            }`}
          >
            {entry.driverName
              .trim()
              .split(/\s+/)
              .slice(0, 2)
              .map((word) => word[0] ?? '')
              .join('')
              .toUpperCase() || '?'}
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-bold text-content">{entry.plate}</div>
            <div className="truncate text-xs text-content-secondary">
              {entry.driverName}
              {entry.helperName === null ? '' : ` + ${entry.helperName}`}
            </div>
            {inTraining.length > 0 && done === undefined && (
              <div className="truncate text-xs font-bold text-hold">
                {inTraining.join(' · ')}
              </div>
            )}
            {open.length > 0 && done === undefined && (
              <div className="truncate text-xs font-bold text-hold">
                Open: {open.map((item) => item.causeLabel ?? item.checkLabel).join(', ')} ·{' '}
                {open[0]?.daysOpen === 0 ? 'today' : `${open[0]?.daysOpen ?? 0} days`}
              </div>
            )}
          </div>
          {done === undefined ? (
            <span className="text-lg text-brand">&rsaquo;</span>
          ) : (
            <Chip status={done} />
          )}
        </button>

      </div>
    );
  };

  return (
    <div>
      <Header
        eyebrow={`${area.name} · ${profile.fullName}`}
        title="Which van?"
        sub={`${due.length} vehicle${due.length === 1 ? '' : 's'} in this area`}
        onBack={onBack}
      />
      <div className="space-y-3 p-4">
        <input
          value={query}
          onChange={(event) => onQuery(event.target.value)}
          placeholder="Plate or driver"
          aria-label="Search vans"
          className="w-full rounded-xl border border-line bg-surface-card px-3 py-2.5 text-sm text-content outline-none"
        />

        {(['van', 'truck'] as const).map((type) => {
          const group = due.filter((entry) => entry.vehicleType === type);
          if (group.length === 0) {
            return null;
          }
          return (
            <div key={type} className="space-y-3">
              <div className="pt-1 text-[11px] font-bold uppercase tracking-wide text-content-secondary">
                {type === 'van' ? 'Delivery vans' : 'Transfer trucks'} ·{' '}
                {group.filter((entry) => checkedPlates.has(entry.plate)).length} of {group.length}{' '}
                checked
              </div>
              {group.map((entry) => row(entry, false))}
            </div>
          );
        })}


        {visible.length === 0 && (
          <p className="py-8 text-center text-sm text-content-secondary">
            {fleet.length === 0
              ? `No vans with an assigned driver in ${area.name}. Add them in the manager dashboard.`
              : 'No van matches that. Check the plate and try again.'}
          </p>
        )}

        <button
          type="button"
          onClick={onReport}
          className="w-full rounded-full border border-line bg-surface-card py-4 text-sm font-bold text-brand"
        >
          View shift report
        </button>
      </div>
    </div>
  );
};

/* ----------------------------- checklist ----------------------------- */

/**
 * Who is actually on this van today.
 *
 * Picked from people already on the system, never typed: a free text
 * field is how the same person ends up on the books twice, and how a
 * rename quietly overwrites someone else's record.
 *
 * Changing it here records the inspection against the right people and
 * leaves the standing assignment alone. The inspector cannot know
 * whether a swap is a sick day or a handover, so she is not asked.
 */
const CrewPicker = ({
  van,
  people,
  crew,
  onChange,
}: {
  van: FleetEntry;
  people: Driver[];
  crew: { driverId: string; helperId: string | null } | null;
  onChange: (next: { driverId: string; helperId: string | null } | null) => void;
}) => {
  const [open, setOpen] = useState(false);

  const driverId = crew?.driverId ?? van.driverId;
  const helperId = crew === null ? van.helperId : crew.helperId;

  const inArea = people.filter((person) => person.active && person.areaId === van.areaId);
  const drivers = inArea.filter((person) => person.staffRole === 'driver');
  const helpers = inArea.filter((person) => person.staffRole === 'helper');

  const changed =
    crew !== null && (crew.driverId !== van.driverId || crew.helperId !== van.helperId);

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mt-2 text-xs font-bold text-content-invert-secondary underline"
      >
        {changed ? 'Crew changed for this check' : 'Someone else on this van?'}
      </button>
    );
  }

  return (
    <div className="mt-3 space-y-3 rounded-lg bg-invert-subtle p-3">
      <div>
        <div className="text-[11px] font-bold uppercase tracking-wide text-content-invert-secondary">
          Driver
        </div>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {drivers.map((person) => (
            <button
              key={person.id}
              type="button"
              onClick={() => onChange({ driverId: person.id, helperId })}
              className={`rounded-full px-3 py-1.5 text-xs font-bold ${
                person.id === driverId
                  ? 'bg-surface-card text-brand'
                  : 'bg-invert-subtle text-content-invert-secondary'
              }`}
            >
              {person.fullName}
            </button>
          ))}
        </div>
      </div>

      <div>
        <div className="text-[11px] font-bold uppercase tracking-wide text-content-invert-secondary">
          Helper
        </div>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {/* A first class option, not something to work around. Vans
              run without a helper often enough that leaving the last
              one selected would quietly credit the wrong person. */}
          <button
            type="button"
            onClick={() => onChange({ driverId, helperId: null })}
            className={`rounded-full px-3 py-1.5 text-xs font-bold ${
              helperId === null
                ? 'bg-surface-card text-brand'
                : 'bg-invert-subtle text-content-invert-secondary'
            }`}
          >
            No helper today
          </button>
          {helpers.map((person) => (
            <button
              key={person.id}
              type="button"
              onClick={() => onChange({ driverId, helperId: person.id })}
              className={`rounded-full px-3 py-1.5 text-xs font-bold ${
                person.id === helperId
                  ? 'bg-surface-card text-brand'
                  : 'bg-invert-subtle text-content-invert-secondary'
              }`}
            >
              {person.fullName}
            </button>
          ))}
        </div>
      </div>

      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="flex-1 rounded-lg bg-surface-card py-2 text-xs font-bold text-brand"
        >
          Done
        </button>
        {changed && (
          <button
            type="button"
            onClick={() => {
              onChange(null);
              setOpen(false);
            }}
            className="flex-1 rounded-lg py-2 text-xs font-bold text-content-invert-secondary"
          >
            Back to the usual crew
          </button>
        )}
      </div>
    </div>
  );
};

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'del'];

/**
 * Corrects the plate or the driver's name from the check screen.
 *
 * The yard is where a wrong plate gets noticed. Making the inspector
 * finish a round against a record they know is wrong, and remember to
 * report it afterwards, is how bad data stays.
 *
 * Names only. Area and van assignment stay with managers, because those
 * change who is due for inspection.
 */
const CorrectDetails = ({
  van,
  onCorrected,
}: {
  van: FleetEntry;
  onCorrected: (plate: string, driverName: string) => void;
}) => {
  const [open, setOpen] = useState(false);
  const [plate, setPlate] = useState(van.plate);
  const [driverName, setDriverName] = useState(van.driverName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (): Promise<void> => {
    setBusy(true);
    setError(null);

    const send = async (target: 'van' | 'driver', id: string, value: string): Promise<boolean> => {
      const response = await fetch('/api/correction', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target, id, value }),
      });
      if (response.ok) {
        return true;
      }
      const body: unknown = await response.json();
      setError(
        typeof body === 'object' && body !== null && 'error' in body
          ? String((body as { error: unknown }).error)
          : 'Could not save the correction',
      );
      return false;
    };

    try {
      if (plate.trim() !== van.plate && !(await send('van', van.vanId, plate))) {
        return;
      }
      if (driverName.trim() !== van.driverName && !(await send('driver', van.driverId, driverName))) {
        return;
      }
      onCorrected(plate.trim().toUpperCase(), driverName.trim());
      setOpen(false);
    } catch {
      setError('Could not reach the server');
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mt-2 text-xs font-bold text-content-invert-secondary underline"
      >
        Wrong plate or name?
      </button>
    );
  }

  return (
    <div className="mt-3 space-y-2 rounded-lg bg-invert-subtle p-3">
      <input
        value={plate}
        onChange={(event) => setPlate(event.target.value.toUpperCase())}
        aria-label="Plate"
        className="w-full rounded-lg border border-line bg-surface-card px-3 py-2 text-sm text-content outline-none"
      />
      <input
        value={driverName}
        onChange={(event) => setDriverName(event.target.value)}
        aria-label="Driver name"
        className="w-full rounded-lg border border-line bg-surface-card px-3 py-2 text-sm text-content outline-none"
      />

      {error !== null && (
        <div className="rounded-lg bg-fail-soft p-2 text-xs font-medium text-fail">{error}</div>
      )}

      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => void save()}
          disabled={busy}
          className="flex-1 rounded-lg bg-surface-card py-2 text-xs font-bold text-brand"
        >
          {busy ? 'Saving…' : 'Save'}
        </button>
        <button
          type="button"
          onClick={() => {
            setPlate(van.plate);
            setDriverName(van.driverName);
            setError(null);
            setOpen(false);
          }}
          className="flex-1 rounded-lg py-2 text-xs font-bold text-content-invert-secondary"
        >
          Cancel
        </button>
      </div>
    </div>
  );
};

const Checklist = ({
  van,
  checkItems,
  answers,
  temp,
  tempOk,
  tempValue,
  tempMin,
  tempMax,
  shiftLabel,
  causes,
  actions,
  notes,
  onNotes,
  training,
  onTraining,
  hasHelper,
  error,
  saving,
  ready,
  blockers,
  answeredCount,
  incompleteCount,
  uploading,
  onKey,
  onPatch,
  onBack,
  onSubmit,
  onError,
  onCorrected,
  openItems,
  people,
  crew,
  onCrew,
}: {
  van: FleetEntry;
  checkItems: CheckItem[];
  answers: Record<string, Answer>;
  temp: string;
  tempOk: boolean;
  tempValue: number | null;
  tempMin: number;
  tempMax: number;
  shiftLabel: string;
  causes: CheckCause[];
  actions: CheckAction[];
  notes: string;
  onNotes: (value: string) => void;
  training: TrainingFlag;
  onTraining: (value: TrainingFlag) => void;
  hasHelper: boolean;
  error: string | null;
  saving: boolean;
  ready: boolean;
  blockers: string[];
  answeredCount: number;
  incompleteCount: number;
  uploading: boolean;
  onKey: (key: string) => void;
  onPatch: (code: string, values: Answer) => void;
  onBack: () => void;
  onSubmit: () => void;
  onError: (message: string) => void;
  onCorrected: (plate: string, driverName: string) => void;
  openItems: OpenItem[];
  people: Driver[];
  crew: { driverId: string; helperId: string | null } | null;
  onCrew: (next: { driverId: string; helperId: string | null } | null) => void;
}) => {
  let label = 'Submit check';
  if (saving) {
    label = 'Saving…';
  } else if (uploading) {
    label = 'Uploading photo…';
  } else if (answeredCount < checkItems.length) {
    label = `${checkItems.length - answeredCount} left to check`;
  } else if (incompleteCount > 0) {
    label = `Pick a cause for ${incompleteCount} failed item${incompleteCount > 1 ? 's' : ''}`;
  }

  return (
    <div>
      <Header
        eyebrow={`${shiftLabel} pre-departure`}
        title={van.plate}
        sub={van.helperName === null ? van.driverName : `${van.driverName} + ${van.helperName}`}
        onBack={onBack}
      >
        <CorrectDetails van={van} onCorrected={onCorrected} />
        <CrewPicker van={van} people={people} crew={crew} onChange={onCrew} />
      </Header>

      <div className="px-5 pt-4">
        <div className="h-1.5 overflow-hidden rounded-full bg-line">
          <div
            className="h-full bg-brand-hero transition-all duration-300"
            style={{ width: `${(answeredCount / checkItems.length) * 100}%` }}
          />
        </div>
      </div>

      <div className="space-y-3 p-4">
        {error !== null && (
          <div className="rounded-lg bg-fail-soft p-3 text-sm font-medium text-fail">
            Not saved: {error}
          </div>
        )}

        {checkItems.map((item) => {
          const answer = answers[item.code] ?? {};
          const border =
            answer.passed === true
              ? 'border-pass'
              : answer.passed === false
                ? 'border-fail'
                : 'border-line';

          return (
            <div key={item.code} className={`rounded-2xl border bg-surface-card p-4 ${border}`}>
              <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-content">
                {item.label}
              </div>
              <div className="mt-0.5 text-xs text-content-secondary">{item.helpText}</div>

              {/* The specific thing to look at, on the specific check.
                  A list she has to remember to open would not get
                  opened at 06:30. */}
              {(() => {
                const previous = openItems.find((entry) => entry.checkCode === item.code);
                if (previous === undefined) {
                  return null;
                }
                return (
                  <div className="mt-2 rounded-lg bg-hold-soft px-3 py-2 text-xs text-hold">
                    <span className="font-bold">
                      Failed{' '}
                      {new Date(previous.failedAt).toLocaleDateString('en-GB', {
                        day: 'numeric',
                        month: 'long',
                      })}
                    </span>
                    {previous.causeLabel === null ? '' : ` · ${previous.causeLabel.toLowerCase()}`}
                    {previous.actionLabel === null
                      ? ''
                      : ` · ${previous.actionLabel.toLowerCase()}`}
                  </div>
                );
              })()}

              {item.inputType === 'temperature' ? (
                <div className="mt-3">
                  <div
                    className={`rounded-lg py-4 text-center transition-colors ${
                      tempValue === null ? 'bg-surface-page' : tempOk ? 'bg-pass-soft' : 'bg-fail-soft'
                    }`}
                  >
                    <div
                      className={`text-4xl font-bold tabular-nums ${
                        tempValue === null ? 'text-content-secondary' : tempOk ? 'text-pass' : 'text-fail'
                      }`}
                    >
                      {temp === '' ? '––' : temp}
                      <span className="ml-1 text-xl">°C</span>
                    </div>
                    <div
                      className={`mt-1 text-[11px] font-bold ${
                        tempValue === null ? 'text-content-secondary' : tempOk ? 'text-pass' : 'text-fail'
                      }`}
                    >
                      {tempValue === null
                        ? 'Enter the reading'
                        : tempOk
                          ? 'Within range'
                          : `Outside ${tempMin} to ${tempMax} °C`}
                    </div>
                  </div>
                  <div className="mt-3 grid grid-cols-3 gap-2">
                    {KEYS.map((key) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => onKey(key)}
                        aria-label={key === 'del' ? 'Delete last digit' : key}
                        className="rounded-lg bg-surface-page py-3.5 text-lg font-bold text-content"
                      >
                        {key === 'del' ? '⌫' : key}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="mt-3 flex gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      onPatch(item.code, {
                        passed: true,
                        note: '',
                        causeId: undefined,
                        actionId: undefined,
                        photoKey: undefined,
                        photoPreview: undefined,
                        // Switching to pass mid upload would otherwise
                        // leave this true and block the whole check.
                        uploading: false,
                      })
                    }
                    className={`flex-1 rounded-full py-3.5 text-sm font-bold ${
                      answer.passed === true ? 'bg-pass text-content-invert' : 'bg-pass-soft text-pass'
                    }`}
                  >
                    {item.code === 'last_service' ? 'Within 15 days' : '✓ Pass'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onPatch(item.code, { passed: false })}
                    className={`flex-1 rounded-full py-3.5 text-sm font-bold ${
                      answer.passed === false ? 'bg-fail text-content-invert' : 'bg-fail-soft text-fail'
                    }`}
                  >
                    {item.code === 'last_service' ? 'Over 15 days ago' : '✗ Fail'}
                  </button>
                </div>
              )}

              {answer.passed === false && (
                <Evidence
                  plate={van.plate}
                  code={item.code}
                  answer={answer}
                  causes={causes.filter((cause) => cause.checkItemId === item.id)}
                  actions={actions}
                  onPatch={onPatch}
                  onError={onError}
                />
              )}
            </div>
          );
        })}

        <div className="rounded-xl border border-line bg-surface-card p-4">
          <div className="text-sm font-bold text-content">Anything else to note?</div>
          <div className="mt-0.5 text-xs text-content-secondary">
            Optional. Anything worth recording that the checks above do not cover.
          </div>
          <textarea
            value={notes}
            onChange={(event) => onNotes(event.target.value)}
            rows={3}
            placeholder="Observations, follow-ups, things to watch"
            className="mt-3 w-full resize-none rounded-lg border border-line bg-surface-page p-3 text-sm text-content outline-none"
          />

          <div className="mt-4 border-t border-line pt-4">
            <div className="text-sm font-bold text-content">Does anyone need training?</div>
            <div className="mt-0.5 text-xs text-content-secondary">
              Your call. It goes on the training queue, not on their record as a penalty.
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2">
              {TRAINING_CHOICES.filter(
                (choice) => hasHelper || (choice.value !== 'helper' && choice.value !== 'both'),
              ).map((choice) => (
                <button
                  key={choice.value}
                  type="button"
                  onClick={() => onTraining(choice.value)}
                  className={`rounded-full px-4 py-2.5 text-sm font-bold ${
                    training === choice.value
                      ? 'border border-brand bg-brand-light text-brand'
                      : 'border border-line bg-surface-card text-content-secondary'
                  }`}
                >
                  {choice.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onSubmit}
          disabled={!ready || saving}
          className="w-full rounded-xl bg-brand-action py-4 text-base font-bold text-content-invert disabled:cursor-not-allowed disabled:bg-line disabled:text-content-secondary"
        >
          {label}
        </button>

        {!ready && blockers.length > 0 && (
          <ul className="space-y-1 px-1 pb-2">
            {blockers.map((blocker) => (
              <li key={blocker} className="text-xs text-content-secondary">
                {blocker}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};

/* ------------------------------ evidence ------------------------------ */

const Evidence = ({
  plate,
  code,
  answer,
  causes,
  actions,
  onPatch,
  onError,
}: {
  plate: string;
  code: string;
  answer: Answer;
  causes: CheckCause[];
  actions: CheckAction[];
  onPatch: (code: string, values: Answer) => void;
  onError: (message: string) => void;
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [noteOpen, setNoteOpen] = useState(answer.note !== undefined && answer.note !== '');

  const handleFile = async (file: File): Promise<void> => {
    onPatch(code, { uploading: true, photoPreview: URL.createObjectURL(file) });
    try {
      const key = await uploadPhoto(plate, code, file);
      onPatch(code, { photoKey: key, uploading: false });
    } catch (cause: unknown) {
      onPatch(code, { uploading: false, photoPreview: undefined });
      onError(cause instanceof Error ? cause.message : 'Photo did not upload');
    }
  };

  return (
    <div className="mt-3 space-y-3 border-t border-dashed border-line pt-3">
      {/* The one required field. Everything below is optional, so this
          comes first rather than last. */}
      {causes.length > 0 && (
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wide text-fail">
            What caused this?
          </div>
          <div className="mt-2 grid gap-1.5">
            {causes.map((cause) => (
              <button
                key={cause.id}
                type="button"
                onClick={() => onPatch(code, { causeId: cause.id })}
                className={`rounded-full px-4 py-2.5 text-left text-sm font-bold ${
                  answer.causeId === cause.id
                    ? 'border border-brand bg-brand-light text-brand'
                    : 'border border-line bg-surface-card text-content-secondary'
                }`}
              >
                {cause.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Tells a held van from a fixed one. Without it the two look
          identical in the record. */}
      {actions.length > 0 && (
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wide text-content-secondary">
            What was done? <span className="font-normal normal-case">Optional</span>
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {actions.map((action) => (
              <button
                key={action.id}
                type="button"
                onClick={() =>
                  onPatch(code, {
                    actionId: answer.actionId === action.id ? undefined : action.id,
                  })
                }
                className={`rounded-full px-3 py-2 text-xs font-bold ${
                  answer.actionId === action.id
                    ? 'border border-brand bg-brand-light text-brand'
                    : 'border border-line bg-surface-card text-content-secondary'
                }`}
              >
                {action.label}
              </button>
            ))}
          </div>
        </div>
      )}

      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file !== undefined) {
            void handleFile(file);
          }
        }}
      />

      {answer.photoPreview === undefined ? (
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="flex-1 rounded-lg border border-line bg-surface-page py-2.5 text-sm font-bold text-content-secondary"
          >
            Add photo
          </button>
          {!noteOpen && (
            <button
              type="button"
              onClick={() => setNoteOpen(true)}
              className="flex-1 rounded-lg border border-line bg-surface-page py-2.5 text-sm font-bold text-content-secondary"
            >
              Add a note
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          <div className="relative">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={answer.photoPreview}
              alt="Evidence"
              className="h-36 w-full rounded-lg object-cover"
            />
            {answer.uploading === true && (
              <div className="absolute inset-0 flex items-center justify-center rounded-lg bg-scrim text-sm font-bold text-content-invert">
                Uploading…
              </div>
            )}
            {answer.uploading !== true && (
              <button
                type="button"
                onClick={() => onPatch(code, { photoKey: undefined, photoPreview: undefined })}
                aria-label="Remove photo"
                className="absolute right-2 top-2 flex h-8 w-8 items-center justify-center rounded-full bg-scrim-strong text-content-invert"
              >
                ✗
              </button>
            )}
          </div>
          {!noteOpen && (
            <button
              type="button"
              onClick={() => setNoteOpen(true)}
              className="w-full rounded-lg border border-line bg-surface-page py-2.5 text-sm font-bold text-content-secondary"
            >
              Add a note
            </button>
          )}
        </div>
      )}

      {/* Kept reachable rather than removed: options cannot capture
          "compressor grinding since Tuesday", and that sentence is often
          the most useful thing in the record. */}
      {noteOpen && (
        <textarea
          value={answer.note ?? ''}
          onChange={(event) => onPatch(code, { note: event.target.value })}
          placeholder="Anything the options above do not cover"
          rows={2}
          autoFocus
          className="w-full resize-none rounded-lg border border-line bg-surface-page p-3 text-sm text-content outline-none"
        />
      )}
    </div>
  );
};

/* ------------------------------ outcome ------------------------------ */

const OutcomeView = ({
  outcome,
  inspectorName,
  onNext,
}: {
  outcome: Outcome;
  inspectorName: string;
  onNext: () => void;
}) => {
  const meta = STATUS_META[outcome.status];
  const cleared = outcome.status === 'compliant';

  const title = cleared ? 'Cleared' : 'Non-compliant';
  const line = cleared
    ? `${outcome.plate} passed every check at ${outcome.time}.`
    : `${outcome.plate} has ${outcome.failedItems.length} failure${
        outcome.failedItems.length === 1 ? '' : 's'
      } to close out.`;

  return (
    <div>
      <div className={`px-6 pb-8 pt-10 text-center ${meta.solid}`}>
        <h1 className="text-2xl font-bold text-content-invert">{title}</h1>
        <p className="mx-auto mt-2 max-w-xs text-sm text-content-invert-strong">{line}</p>
      </div>

      <div className="space-y-3 p-4">

        {outcome.failedItems.length > 0 && (
          <div className="overflow-hidden rounded-xl border border-line bg-surface-card">
            <div className="border-b border-line px-4 py-3 text-[11px] font-bold uppercase tracking-wide text-content-secondary">
              Failed items
            </div>
            {outcome.failedItems.map((item) => (
              <div key={item} className="border-b border-line px-4 py-3 text-sm font-bold text-content last:border-b-0">
                {item}
              </div>
            ))}
          </div>
        )}

        <div className="rounded-xl border border-line bg-surface-card p-4 text-xs text-content-secondary">
          Recorded {outcome.time} by {inspectorName}. Record locked — corrections need a new check.
        </div>

        <button
          type="button"
          onClick={onNext}
          className="w-full rounded-xl bg-brand-action py-4 text-base font-bold text-content-invert"
        >
          Next van
        </button>
      </div>
    </div>
  );
};

/* ------------------------------- report ------------------------------- */

const Report = ({
  today,
  area,
  slack,
  inspectorName,
  shiftLabel,
  tempMin,
  tempMax,
  onBack,
}: {
  today: InspectionSummary[];
  area: Area | null;
  slack: SlackSend;
  inspectorName: string;
  shiftLabel: string;
  tempMin: number;
  tempMax: number;
  onBack: () => void;
}) => {
  const records = area === null ? today : today.filter((r) => r.areaName === area.name);
  // The send always covers the whole shift, so the button names every
  // area it will include rather than just the one being viewed.
  const areasVisited = [...new Set(today.map((record) => record.areaName))].sort();

  const counts: Record<InspectionStatus, number> = {
    compliant: 0,
    noncompliant: 0,
    action_required: 0,
  };
  for (const record of records) {
    // Historic records may carry the retired action_required status.
    counts[record.status === 'compliant' ? 'compliant' : 'noncompliant'] += 1;
  }

  const total = records.length === 0 ? 1 : records.length;
  const pct = Math.round((counts.compliant / total) * 100);

  return (
    <div>
      <Header
        eyebrow={`${shiftLabel} · pre-departure`}
        title={`${shiftLabel} report`}
        sub={area === null ? 'All areas' : area.name}
        onBack={onBack}
      />
      <div className="space-y-4 p-4">
        <div className="grid grid-cols-2 gap-2">
          {(['compliant', 'noncompliant'] as InspectionStatus[]).map((key) => (
            <div key={key} className={`rounded-xl p-3 text-center ${STATUS_META[key].bg}`}>
              <div className={`text-3xl font-bold ${STATUS_META[key].text}`}>{counts[key]}</div>
              <div className={`mt-0.5 text-[10px] font-bold uppercase tracking-wide ${STATUS_META[key].text}`}>
                {STATUS_META[key].label}
              </div>
            </div>
          ))}
        </div>

        <div className="rounded-xl border border-line bg-surface-card p-4">
          <div className="flex items-baseline justify-between">
            <span className="text-xs font-bold uppercase tracking-wide text-content-secondary">
              Cleared first time
            </span>
            <span
              className={`text-2xl font-bold ${
                pct >= 80 ? 'text-pass' : pct >= 50 ? 'text-hold' : 'text-fail'
              }`}
            >
              {pct}%
            </span>
          </div>
        </div>

        {records.length === 0 ? (
          <p className="py-8 text-center text-sm text-content-secondary">No checks recorded yet this shift.</p>
        ) : (
          <div className="overflow-hidden rounded-xl border border-line bg-surface-card">
            <div className="border-b border-line px-4 py-3 text-[11px] font-bold uppercase tracking-wide text-content-secondary">
              Vehicles checked
            </div>
            {records.map((record) => (
              <div
                key={record.id}
                className="flex items-center justify-between gap-2 border-b border-line px-4 py-3 last:border-b-0"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-sm font-bold text-content">
                    {record.plate}
                    {record.tempReadingC !== null && (
                      <span
                        className={`text-xs tabular-nums ${
                          record.tempReadingC >= tempMin && record.tempReadingC <= tempMax
                            ? 'text-pass'
                            : 'text-fail'
                        }`}
                      >
                        {record.tempReadingC.toFixed(1)}°C
                      </span>
                    )}
                  </div>
                  <div className="truncate text-xs text-content-secondary">
                    {record.areaName} · {record.driverName}
                  </div>
                </div>
                <Chip status={record.status} />
              </div>
            ))}
          </div>
        )}

        {records.length > 0 && (
          <SlackPanel
            slack={slack}
            areasVisited={areasVisited}
            shiftLabel={shiftLabel}
            inspectorName={inspectorName}
            vehicleCount={today.length}
          />
        )}

        <button
          type="button"
          onClick={onBack}
          className="w-full rounded-xl bg-brand-action py-4 text-base font-bold text-content-invert"
        >
          Back to vans
        </button>
      </div>
    </div>
  );
};
