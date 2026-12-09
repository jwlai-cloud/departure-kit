import React, { useEffect, useState, useCallback } from 'react';
import ForgeReconciler, {
  Text, Stack, Inline, Button, Link, SectionMessage, Spinner, Heading, Lozenge, DynamicTable, Select, ProgressBar, UserPicker, Strong, Box, xcss, Textfield,
} from '@forge/react';
import { invoke, view } from '@forge/bridge';
import { AgentTimeline } from '@codegeist/agent/timeline.jsx';
import { whyNoModel, agentFallbackNote } from '../lib/fallback.js';

const RISK = { high: 'removed', medium: 'moved', low: 'default' };
const KIND = { jira: 'Work item', page: 'Page', goal: 'Goal', project: 'Project', team: 'Team' };
const ACTION = { jira: 'Reassign', page: 'Change owner' };
const card = xcss({ padding: 'space.200', borderColor: 'color.border', borderWidth: 'border.width', borderStyle: 'solid', borderRadius: 'border.radius' });

// "If this person left tomorrow" (#10): rank a team's people by what would be stranded.
// A write shows as running for at most 15 minutes (the lock's TTL): a lost job never leaves
// the button disabled for good (Fable S4).
const writingNow = (plan) => plan.handover?.status === 'writing' && (!plan.handover.writingAt || Date.now() - Date.parse(plan.handover.writingAt) < 15 * 60_000);

const BusFactor = () => {
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [res, setRes] = useState(null);
  const show = async () => {
    setBusy(true);
    setError(null);
    try {
      setRes(await invoke('busFactor', { projectKey: key }));
    } catch (e) {
      setError(e.message ?? String(e));
    } finally {
      setBusy(false);
    }
  };
  const rows = (res?.people ?? []).map((p) => ({
    key: p.accountId,
    cells: [
      { key: 'who', content: p.name },
      { key: 'only', content: p.onlyThem ? <Lozenge appearance="removed">{`${p.onlyThem} only them`}</Lozenge> : <Text>0</Text> },
      { key: 'high', content: String(p.atRisk) },
      { key: 'open', content: String(p.open) },
      {
        key: 'top',
        content: (
          <Stack space="space.050">
            {p.top.map((t) => (
              <Text key={t.key} size="small">
                <Link href={t.url} openNewTab>{t.title}</Link>
                {t.reasons.length ? ` (${t.reasons.join('; ')})` : ''}
              </Text>
            ))}
          </Stack>
        ),
      },
    ],
  }));
  return (
    <Stack space="space.100">
      <Heading as="h3">If someone left tomorrow</Heading>
      <Text>Pick a team's Jira project. People are ranked by open work only they have touched, then by work due soon or high priority. Plan a handover before anyone leaves.</Text>
      <Inline space="space.100" alignBlock="end">
        <Textfield name="projectKey" placeholder="Project key, e.g. DKD" value={key} onChange={(e) => setKey(e.target.value)} />
        <Button isDisabled={busy || !key.trim()} onClick={show}>Show the bus factor</Button>
        {busy && <Spinner label="Reading the project" />}
      </Inline>
      {error && (
        <SectionMessage appearance="error">
          <Text>{error}</Text>
        </SectionMessage>
      )}
      {res && (
        <Stack space="space.050">
          <DynamicTable
            head={{ cells: [{ key: 'who', content: 'Person' }, { key: 'only', content: 'Only them' }, { key: 'high', content: 'At risk' }, { key: 'open', content: 'Open' }, { key: 'top', content: 'Most at risk' }] }}
            rows={rows}
            emptyView={`No open, assigned work in ${res.projectKey} that you can see.`}
          />
          {res.capped && (
            <SectionMessage appearance="warning">
              <Text>{`Counts are partial: only the first ${res.scanned} open work items, by priority, were read. Someone with a lot of lower-priority work may rank too low.`}</Text>
            </SectionMessage>
          )}
        </Stack>
      )}
    </Stack>
  );
};

const Demo = ({ onPlan }) => {
  const [step, setStep] = useState('');
  const [done, setDone] = useState(null);
  const [error, setError] = useState(null);
  const load = async () => {
    setError(null);
    setDone(null);
    try {
      setStep('Picking people from this site…');
      const people = await invoke('demoPeople');
      setStep('Creating the Jira project…');
      const project = await invoke('demoProject');
      setStep(`Creating ${people.leaver.name}'s work items…`);
      const issues = await invoke('demoIssues');
      setStep(`Creating ${people.leaver.name}'s pages…`);
      const pages = await invoke('demoPages');
      setStep('Raising an "Employee departure" request…');
      const request = await invoke('demoRequest');
      setDone({ ...people, ...project, ...issues, ...pages, ...request });
    } catch (e) {
      setError(e.message ?? String(e));
    } finally {
      setStep('');
    }
  };
  return (
    <Stack space="space.100">
      <Heading as="h3">Try it with demo data</Heading>
      <Text>
        Picks people already on this site (you stand in when there are fewer than three others). Gives one of them (the leaver) work items in a Jira project, some reported by the other two and some only
        by the leaver, and a few Confluence pages. Then raises an "Employee departure" request for them. Everything is marked as demo data.
      </Text>
      <Inline space="space.100" alignBlock="center">
        <Button appearance="primary" isDisabled={!!step} onClick={load}>
          Load demo data
        </Button>
        {step && <Spinner label="Loading" />}
        {step && <Text>{step}</Text>}
      </Inline>
      {error && (
        <SectionMessage appearance="error" title="Could not load demo data">
          <Text>{error}</Text>
        </SectionMessage>
      )}
      {done && (
        <SectionMessage appearance="success" title="Demo data is ready">
          <Text>
            Leaver: <Strong>{done.leaver.name}</Strong>. {done.issueCount} work items in {done.projectKey} ({done.issuesCreated} new) and {done.pageCount} pages.
          </Text>
          {done.requestUrl ? (
            <Text>
              Departure request:{' '}
              <Link href={done.requestUrl} openNewTab>
                {done.requestKey}
              </Link>
              . The plan appears below within a minute (Jira events can take up to 3 minutes).
            </Text>
          ) : (
            <Text>Could not raise the request ({done.requestError}). Plan the handover by hand below.</Text>
          )}
          <Button onClick={onPlan}>Refresh plans</Button>
        </SectionMessage>
      )}
    </Stack>
  );
};

// The Handover agent: investigates, proposes owners, a person approves each write.
const AgentCard = ({ planId, locked, onChanged }) => {
  const [run, setRun] = useState(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  // A resolver that returns null arrives as {} through Forge: no runId means no run.
  const asRun = (v) => (v?.runId ? v : null);
  const load = useCallback(async () => {
    try {
      setRun(asRun(await invoke('agentView', { planId })));
    } catch (e) {
      setError(e.message ?? String(e));
      setRun((r) => (r === undefined ? null : r));
    }
  }, [planId]);
  useEffect(() => {
    load();
  }, [load]);
  // Poll while the agent works, and (slower) while it waits: after an approval the next
  // step runs in the background, and new proposals appear without a reload.
  useEffect(() => {
    if (!run || !['running', 'queued', 'awaiting_approval', 'cancelling'].includes(run.status)) return undefined;
    const t = setTimeout(async () => {
      await load();
      onChanged?.(); // agent writes mark plan items as they happen
    }, run.status === 'awaiting_approval' ? 8000 : 3000);
    return () => clearTimeout(t);
  }, [run, load]);
  useEffect(() => {
    if (run?.status === 'done') onChanged?.();
  }, [run?.status]);
  const act = async (name, payload) => {
    setBusy(true);
    setError(null);
    try {
      const next = await invoke(name, { planId, ...payload });
      setRun(asRun(next));
      if (next?.errors?.length) setError(`Some decisions failed: ${next.errors.join('; ')}`);
      onChanged?.();
    } catch (e) {
      setError(e.message ?? String(e));
    } finally {
      setBusy(false);
    }
  };
  if (run === undefined) return <Spinner label="Loading agent" />;
  // Approved together: the writes on screen, never an irreversible one (a public comment,
  // resolving the request): those are approved one by one.
  const bulk = (run?.pending ?? []).filter((p) => p.effect === 'write');
  return (
    <Box xcss={card}>
      <Stack space="space.100">
        <Heading as="h3">Handover agent</Heading>
        <Text>The agent looks through the Teamwork Graph, Jira and Confluence, decides what is at risk and who should own it, and proposes each change. Nothing changes until you approve it.</Text>
        {error && (
          <SectionMessage appearance="error">
            <Text>{error}</Text>
          </SectionMessage>
        )}
        {run?.waitingForQueue && (
          <SectionMessage appearance="warning">
            <Text>Waiting for the queue. Forge did not take the job yet; it is tried again within about 10 minutes.</Text>
          </SectionMessage>
        )}
        {agentFallbackNote(run) && (
          <SectionMessage appearance="information">
            <Text>{agentFallbackNote(run)}</Text>
          </SectionMessage>
        )}
        {run && <AgentTimeline view={run} busy={busy || locked} onApprove={(callId) => act('decide', { callId, action: 'approve' })} onReject={(callId) => act('decide', { callId, action: 'reject' })} />}
        <Inline space="space.100">
          {bulk.length > 1 && (
            <Button appearance="primary" isDisabled={busy || locked} onClick={() => act('decide', { callIds: bulk.map((p) => p.callId), action: 'approve' })}>
              {`Approve these ${bulk.length}`}
            </Button>
          )}
          {run && ['running', 'queued', 'awaiting_approval'].includes(run.status) && (
            <Button appearance="subtle" isDisabled={busy || locked} onClick={() => act('cancelAgent', {})}>
              Stop the agent
            </Button>
          )}
          {(!run || ['done', 'stopped', 'failed', 'cancelled'].includes(run.status)) && (
            <Button appearance={run ? 'default' : 'primary'} isDisabled={busy || locked} onClick={() => act('startAgent', {})}>
              {run ? 'Run the agent again' : 'Investigate with the agent'}
            </Button>
          )}
          {busy && <Spinner label="Working" />}
        </Inline>
      </Stack>
    </Box>
  );
};

const Plan = ({ planId, onBack }) => {
  const [plan, setPlan] = useState(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState(null);

  const load = useCallback(async () => setPlan(await invoke('getPlan', { planId })), [planId]);
  useEffect(() => {
    load();
  }, [load]);
  // Poll while the map or the handover page is being built.
  useEffect(() => {
    if (!plan) return undefined;
    const waiting = (plan.status === 'mapping' && Date.now() - Date.parse(plan.createdAt) < 120_000) || writingNow(plan);
    if (!waiting) return undefined;
    const t = setTimeout(load, 3000);
    return () => clearTimeout(t);
  }, [plan, load]);

  const act = async (name, payload, label) => {
    setBusy(label);
    setError(null);
    try {
      setPlan(await invoke(name, { planId, ...payload }));
    } catch (e) {
      setError(e.message ?? String(e));
    } finally {
      setBusy('');
    }
  };

  if (!plan) return <Spinner label="Loading plan" />;
  const back = <Button appearance="subtle" onClick={onBack}>← All plans</Button>;
  // Only request-started plans are ever seen as "mapping" (the queue is mapping them).
  // Two minutes without a result means the job died: offer a retry instead of waiting forever.
  const stuck = plan.status === 'mapping' && Date.now() - Date.parse(plan.createdAt) > 120_000;
  if (plan.status === 'mapping' && !stuck)
    return (
      <Stack space="space.100">
        {back}
        <Inline space="space.100" alignBlock="center">
          <Spinner label="Mapping" />
          <Text>Mapping {plan.leaver.name}'s work from the Teamwork Graph, Jira and Confluence…</Text>
        </Inline>
      </Stack>
    );
  if (plan.status === 'waiting')
    return (
      <Stack space="space.100">
        {back}
        <Heading as="h2">Handover plan: {plan.leaver.name}</Heading>
        <SectionMessage appearance="information" title="Not mapped yet">
          <Text>
            This plan comes from request {plan.requestKey}. Map {plan.leaver.name}'s work now: it is read with your own access, and you become the plan's manager.
          </Text>
          {error && <Text>{error}</Text>}
          <Inline space="space.100" alignBlock="center">
            <Button appearance="primary" isDisabled={!!busy} onClick={() => act('remap', {}, 'Mapping')}>Map their work now</Button>
            {busy && <Spinner label={busy} />}
          </Inline>
        </SectionMessage>
      </Stack>
    );
  if (plan.status === 'error' || stuck)
    return (
      <Stack space="space.100">
        {back}
        <SectionMessage appearance="error" title="Could not build the plan">
          <Text>{stuck ? 'Mapping did not finish.' : plan.error}</Text>
          {error && <Text>{error}</Text>}
          <Inline space="space.100" alignBlock="center">
            <Button isDisabled={!!busy} onClick={() => act('remap', {}, 'Mapping again')}>Map again</Button>
            {busy && <Spinner label={busy} />}
          </Inline>
        </SectionMessage>
      </Stack>
    );

  const locked = !!plan.signedOff;
  const only = plan.items.filter((i) => i.risk.onlyYou).length;
  const people = new Map();
  for (const i of plan.items) for (const p of [i.suggestion, ...(i.alternatives ?? [])]) if (p) people.set(p.accountId, p.name);
  for (const t of plan.teammates ?? []) people.set(t.accountId, t.name);

  const rows = plan.items.map((i) => {
    const owner = i.decision ?? i.suggestion;
    const options = [...people.entries()].map(([value, label]) => ({ value, label }));
    return {
      key: i.id,
      cells: [
        { key: 'risk', content: <Stack space="space.050"><Lozenge appearance={RISK[i.risk.level]}>{i.risk.level}</Lozenge>{i.risk.onlyYou && <Lozenge appearance="removed" isBold>only {plan.leaver.name.split(' ')[0]}</Lozenge>}</Stack> },
        { key: 'item', content: <Stack space="space.050"><Text size="small">{KIND[i.kind]}</Text>{i.url ? <Link href={i.url} openNewTab>{i.title}</Link> : <Text>{i.title}</Text>}{i.stale && <Text size="small">No longer in the latest map</Text>}</Stack> },
        { key: 'why', content: <Text size="small">{i.risk.reasons.join('; ') || '—'}</Text> },
        {
          key: 'owner',
          content:
            i.kind === 'team' ? (
              <Text size="small">Pick a new team contact</Text>
            ) : (
              <Stack space="space.050">
                <Select
                  isDisabled={locked || i.status === 'done'}
                  options={options}
                  value={owner ? { value: owner.accountId, label: owner.name } : undefined}
                  placeholder="Pick an owner"
                  onChange={(o) => act('setOwner', { itemId: i.id, accountId: o.value, name: o.label }, 'Saving')}
                />
                {i.suggestion && !i.decision && <Text size="small">{i.suggestion.why}</Text>}
              </Stack>
            ),
        },
        {
          key: 'do',
          content: (
            <Stack space="space.050">
              {i.status === 'done' ? (
                <Lozenge appearance="success">done</Lozenge>
              ) : (
                <Button isDisabled={locked || !!busy} onClick={() => act('executeItem', { itemId: i.id }, 'Working')}>
                  {ACTION[i.kind] ?? 'Mark done'}
                </Button>
              )}
              {i.how === 'manual' && i.status !== 'done' && (
                <Button appearance="subtle" isDisabled={locked} onClick={() => act('executeItem', { itemId: i.id, manual: true }, 'Working')}>
                  Mark done
                </Button>
              )}
              {i.task && i.status !== 'done' && <Text size="small">{i.task}</Text>}
              {i.status === 'failed' && <Text size="small">Failed: {i.note}</Text>}
              {i.status !== 'failed' && i.note && <Text size="small">{i.note}</Text>}
            </Stack>
          ),
        },
      ],
    };
  });

  return (
    <Stack space="space.200">
      {back}
      <Heading as="h2">Handover plan: {plan.leaver.name}</Heading>
      <Text>
        {plan.items.length} items, {plan.items.filter((i) => i.risk.level === 'high').length} high risk, <Strong>{only} only {plan.leaver.name} has worked on</Strong>.
        {plan.requestKey ? ` From request ${plan.requestKey}.` : ''}
      </Text>
      <Inline space="space.100" alignBlock="center">
        <Box xcss={xcss({ width: '300px' })}>
          <ProgressBar value={plan.progress.total ? plan.progress.done / plan.progress.total : 0} />
        </Box>
        <Text>
          {plan.progress.done} of {plan.progress.total} handed over
        </Text>
      </Inline>
      {!plan.graphRead && !locked && (
        <SectionMessage appearance="information" title="Mapped from Jira and Confluence search only">
          <Text>This plan was started by a request, so the Teamwork Graph was not read (it only answers a signed-in person). Map again to add goals, projects, teams and teammates.</Text>
          <Button isDisabled={!!busy} onClick={() => act('remap', {}, 'Mapping again')}>Map again with the Teamwork Graph</Button>
        </SectionMessage>
      )}
      {error && (
        <SectionMessage appearance="error">
          <Text>{error}</Text>
        </SectionMessage>
      )}
      {busy && <Spinner label={busy} />}
      <AgentCard planId={planId} locked={locked} onChanged={load} />
      <DynamicTable
        head={{ cells: [{ key: 'risk', content: 'Risk' }, { key: 'item', content: 'Item' }, { key: 'why', content: 'Why' }, { key: 'owner', content: 'New owner' }, { key: 'do', content: 'Handover' }] }}
        rows={rows}
        emptyView="Nothing found for this person."
      />
      <Box xcss={card}>
        <Stack space="space.100">
          <Heading as="h3">Handover page</Heading>
          {writingNow(plan) && (
            <Inline space="space.100" alignBlock="center">
              <Spinner label="Writing" />
              <Text>Writing the handover page (about 30 seconds)…</Text>
            </Inline>
          )}
          {plan.handover?.status === 'error' && <Text>Could not write the page: {plan.handover.error}</Text>}
          {plan.handover?.url && (
            <Text>
              <Link href={plan.handover.url} openNewTab>
                Open the handover page
              </Link>
              {plan.handover.source === 'fallback' ? ` (written without AI: ${whyNoModel(plan.handover.reasonCode)})` : ''}
            </Text>
          )}
          {plan.handover?.url && plan.handover.restricted === false && (
            <SectionMessage appearance="warning">
              <Text>Confluence did not accept the page restriction, so everyone who can see the space can read this page. Restrict it from the page (••• → Restrictions).</Text>
            </SectionMessage>
          )}
          {plan.handover?.summary && <Text>{plan.handover.summary}</Text>}
          <Inline>
            <Button isDisabled={writingNow(plan) || locked} onClick={() => act('writeHandover', {}, 'Starting')}>
              {plan.handover?.url ? 'Update the handover page' : 'Write the handover page'}
            </Button>
          </Inline>
        </Stack>
      </Box>
      <Box xcss={card}>
        <Stack space="space.100">
          <Heading as="h3">Manager sign-off</Heading>
          {plan.signedOff ? (
            <SectionMessage appearance="success" title="Signed off">
              <Text>
                {plan.signedOff.name} signed off on {plan.signedOff.at.slice(0, 10)}
                {plan.signedOff.open ? ` with ${plan.signedOff.open} items still open` : ''}.
                {plan.requestKey ? (plan.requestClosed ? ` Request ${plan.requestKey} closed (${plan.requestClosed}).` : ` Request ${plan.requestKey} updated.`) : ''}
              </Text>
            </SectionMessage>
          ) : (
            <Inline space="space.100">
              <Button appearance="primary" isDisabled={!plan.progress.complete || !!busy} onClick={() => act('signOff', {}, 'Signing off')}>
                Sign off
              </Button>
              {!plan.progress.complete && (
                <Button appearance="subtle" isDisabled={!!busy} onClick={() => act('signOff', { force: true }, 'Signing off')}>
                  Sign off with {plan.progress.total - plan.progress.done} open
                </Button>
              )}
            </Inline>
          )}
        </Stack>
      </Box>
      <Text size="small">
        Sources: {Object.entries(plan.sources ?? {}).map(([k, v]) => `${k}: ${v}`).join(' · ')}
      </Text>
    </Stack>
  );
};

const App = () => {
  const [home, setHome] = useState(null);
  const [open, setOpen] = useState(null);
  const [leaver, setLeaver] = useState(null);
  const [error, setError] = useState(null);
  const [starting, setStarting] = useState(false);

  const load = async () => {
    let planId;
    try {
      const ctx = await view.getContext();
      planId = new URLSearchParams(String(ctx?.extension?.location ?? '').split('?')[1] ?? '').get('plan') ?? undefined;
    } catch {
      // no URL in context: show the list
    }
    const h = await invoke('getHome', { planId });
    setHome(h);
    if (h.openId && !open) setOpen(h.openId);
  };
  useEffect(() => {
    load();
  }, []);

  const start = async () => {
    setError(null);
    setStarting(true);
    try {
      const plan = await invoke('startPlan', { accountId: leaver.id, name: leaver.name ?? leaver.displayName });
      setOpen(plan.id);
    } catch (e) {
      setError(e.message ?? String(e));
    } finally {
      setStarting(false);
    }
  };

  if (open) return <Plan planId={open} onBack={() => { setOpen(null); load(); }} />;
  if (!home) return <Spinner label="Loading" />;

  const planRows = home.plans.map((p) => ({
    key: p.id,
    cells: [
      { key: 'who', content: <Button appearance="link" onClick={() => setOpen(p.id)}>{p.leaverName}</Button> },
      { key: 'req', content: <Text>{p.requestKey || '—'}</Text> },
      { key: 'status', content: <Lozenge appearance={p.status === 'signed-off' ? 'success' : 'inprogress'}>{p.status}</Lozenge> },
      { key: 'at', content: <Text>{p.createdAt.slice(0, 16).replace('T', ' ')}</Text> },
    ],
  }));

  return (
    <Stack space="space.300">
      <Stack space="space.100">
        <Heading as="h1">Departure Kit</Heading>
        <Text>Nothing gets dropped when someone leaves. Map everything a person owns, hand each item to a new owner, write the handover page and sign it off.</Text>
      </Stack>
      <Stack space="space.100">
        <Heading as="h3">Plan a handover</Heading>
        <Text>Raise an "Employee departure" request in Jira Service Management, or pick the person here.</Text>
        <Inline space="space.100" alignBlock="end">
          <Box xcss={xcss({ width: '320px' })}>
            <UserPicker label="Who is leaving?" name="leaver" onChange={(u) => setLeaver(u)} />
          </Box>
          <Button appearance="primary" isDisabled={!leaver || starting} onClick={start}>
            Plan handover
          </Button>
          {starting && <Spinner label="Mapping" />}
          {starting && <Text>Mapping their work (about 15 seconds)…</Text>}
        </Inline>
        {error && (
          <SectionMessage appearance="error">
            <Text>{error}</Text>
          </SectionMessage>
        )}
      </Stack>
      <Stack space="space.100">
        <Inline spread="space-between" alignBlock="center">
          <Heading as="h3">Handover plans</Heading>
          <Button appearance="subtle" onClick={load}>Refresh</Button>
        </Inline>
        <DynamicTable
          head={{ cells: [{ key: 'who', content: 'Leaver' }, { key: 'req', content: 'Request' }, { key: 'status', content: 'Status' }, { key: 'at', content: 'Started' }] }}
          rows={planRows}
          emptyView="No handovers yet."
        />
      </Stack>
      <BusFactor />
      <Demo onPlan={load} />
    </Stack>
  );
};

ForgeReconciler.render(<App />);
