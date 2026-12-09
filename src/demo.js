// "Load demo data" (shared ADR 0003). Uses people already on the site, so the map and
// the suggestions run on real accounts. Short steps, each well under the 25 s limit.
//
// Work items and pages are created AS THE APP. Otherwise the person clicking "Load demo
// data" would be the creator of everything and count as a co-contributor, and no item
// would be "only the leaver". App (bot) accounts never count as contributors (map.js).
import api from '@forge/api';
import { route, jira, confluence, createPage, rethrowAuth } from './atlassian.js';
import { setConfig, getConfig } from './store.js';
import { ensureRequestType, createRequest } from './jsm.js';
import { changePageOwner } from './execute.js';

const PROJECT_KEY = 'DKD';
const SPACE_KEY = 'DKDEMO';
const TAG = 'Demo data created by Departure Kit.';

const adf = (...paragraphs) => ({ type: 'doc', version: 1, content: paragraphs.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })) });
const inDays = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

// Demo steps write as the app, so only Jira admins may run them, and every step takes
// its people from demoPeople on the server, never from the browser.
export async function requireAdmin() {
  const r = await jira(api.asUser(), route`/rest/api/3/mypermissions?permissions=ADMINISTER`);
  if (!r?.permissions?.ADMINISTER?.havePermission) throw new Error('Only a Jira admin can load demo data.');
}

// Step 1: the leaver and two peers. The leaver is someone other than the current user; the
// peers are the next people on the site, and the admin running the demo fills in when the
// site is small (Fable J2: a fresh site may have only one other person).
// Deterministic (sorted by name), so each later step gets the same people.
export async function demoPeople(me) {
  const users = await jira(api.asApp(), route`/rest/api/3/users/search?maxResults=200`);
  const people = (users ?? [])
    .filter((u) => u.accountType === 'atlassian' && u.active && u.accountId !== me)
    .sort((a, b) => a.displayName.localeCompare(b.displayName))
    .map((u) => ({ accountId: u.accountId, name: u.displayName }));
  if (!people.length) throw new Error('Demo data needs at least one other person on this site, to play the person leaving. Invite a teammate, then try again.');
  const [leaver, ...others] = people;
  const peers = others.slice(0, 2);
  if (peers.length < 2) {
    const self = await jira(api.asUser(), route`/rest/api/3/myself`);
    while (peers.length < 2) peers.push({ accountId: me, name: self?.displayName ?? 'You' });
  }
  return { leaver, peers };
}

// Step 2: a Jira project the demo work lives in.
export async function demoProject(me) {
  const user = api.asUser();
  try {
    await jira(user, route`/rest/api/3/project/${PROJECT_KEY}`);
  } catch (e) {
    if (e.status !== 404) throw e;
    await jira(user, route`/rest/api/3/project`, {
      body: {
        key: PROJECT_KEY,
        name: 'Departure Kit Demo',
        projectTypeKey: 'software',
        projectTemplateKey: 'com.pyxis.greenhopper.jira:gh-simplified-kanban-classic',
        leadAccountId: me,
      },
    }).catch((err) => {
      rethrowAuth(err);
      console.warn(`demo project ${PROJECT_KEY} not created: ${err.message.slice(0, 300)}`);
      // The demo project is a Jira Software kanban project: without Jira Software (or the
      // right to create projects) Jira refuses it with a 400 or 403. Anything else (a
      // rate limit, an outage) is thrown as it is.
      if (![400, 403, 404].includes(err.status)) throw err;
      throw new Error(`Could not create the demo project ${PROJECT_KEY}: the demo needs Jira Software and the right to create projects. Add Jira Software to the site, or create any project with key ${PROJECT_KEY} yourself, then load demo data again. (Jira said: ${err.message.slice(0, 120)})`);
    });
  }
  return { projectKey: PROJECT_KEY };
}

// [summary, reporter: 'leaver' | 0 | 1 (peer index), priority, due in days]
const ISSUES = [
  ['Renew the payment provider TLS certificate before it expires', 'leaver', 'Highest', 9],
  ['Monthly revenue reconciliation script (runs on the leaver\'s laptop)', 'leaver', 'High', 20],
  ['Vendor contract renewal: data warehouse', 'leaver', 'Medium', 40],
  ['Migrate billing alerts to the new on-call rotation', 0, 'High', 14],
  ['Customer escalation: invoices sent twice to ACME', 1, 'Highest', 3],
  ['Clean up unused feature flags in checkout', 0, 'Low', null],
  ['Quarterly access review for the finance tools', 1, 'Medium', 60],
];

// Step 3: work items assigned to the leaver. Reporter is the leaver ("only them") or a peer (shared).
export async function demoIssues({ leaver, peers }) {
  const projectKey = PROJECT_KEY;
  const app = api.asApp();
  // Any assignee: a demo item already handed over must not be created again.
  const existing = await jira(app, route`/rest/api/3/search/jql?jql=${`project = ${projectKey}`}&fields=summary&maxResults=100`);
  const have = new Set((existing.issues ?? []).map((i) => i.fields.summary));
  let created = 0;
  for (const [summary, who, priority, due] of ISSUES) {
    if (have.has(summary)) continue;
    const reporter = who === 'leaver' ? leaver : peers[who];
    const fields = {
      project: { key: projectKey },
      issuetype: { name: 'Task' },
      summary,
      description: adf(TAG),
      assignee: { accountId: leaver.accountId },
      reporter: { accountId: reporter.accountId },
      priority: { name: priority },
      ...(due ? { duedate: inDays(due) } : {}),
      ...(/customer/i.test(summary) ? { labels: ['customer'] } : {}),
    };
    try {
      await jira(app, route`/rest/api/3/issue`, { body: { fields } });
    } catch (e) {
      // Some sites hide priority or due date on the create screen. Retry without them; keep the
      // reporter, or the item would wrongly read as only the leaver's.
      console.warn(`demo issue full create failed, retrying: ${e.message}`);
      const { priority: _p, duedate: _d, labels: _l, ...essentials } = fields;
      await jira(app, route`/rest/api/3/issue`, { body: { fields: essentials } });
    }
    created++;
  }
  return { issueCount: ISSUES.length, issuesCreated: created };
}

const PAGES = [
  ['Billing runbook: month-end close (demo)', '<p>Steps to close the month in the billing system. Only the author has run this end to end.</p>'],
  ['Payment provider: certificate rotation (demo)', '<p>Where the certificates live, who at the provider to call, and the order of steps.</p>'],
  ['Finance tools access matrix (demo)', '<p>Who has access to which finance tool, reviewed every quarter.</p>'],
];

// Step 4: a space and three pages, owned by the leaver (if Confluence lets us set the owner).
export async function demoPages({ leaver }) {
  const app = api.asApp();
  const user = api.asUser();
  let space = (await confluence(user, route`/wiki/api/v2/spaces?keys=${SPACE_KEY}`)).results?.[0];
  if (!space) {
    space = await confluence(user, route`/wiki/api/v2/spaces`, { body: { key: SPACE_KEY, name: 'Departure Kit demo' } }).catch(async (e) => {
      rethrowAuth(e);
      console.warn(`could not create demo space: ${e.message}`);
      return (await confluence(user, route`/wiki/api/v2/spaces?type=global&limit=1`)).results?.[0];
    });
    if (!space) throw new Error('No Confluence space found. Create any space, then load demo data again.');
  }
  // Only the demo leaver's handover page goes in the demo space (Fable S1).
  await setConfig({ demoSpaceId: String(space.id), demoLeaverId: leaver.accountId, spaceId: null });
  let owned = 0;
  for (const [title, body] of PAGES) {
    const found = (await confluence(user, route`/wiki/api/v2/pages?space-id=${space.id}&title=${title}`)).results?.[0];
    const id = found ? String(found.id) : (await createPage(app, { spaceId: space.id, title, storage: `<p><em>${TAG}</em></p>${body}` })).id;
    // Owner change is the open question in ADR 0002; the result is recorded in config.
    const ok = await changePageOwner(app, id, leaver.accountId).catch((e) => {
      console.warn(`demo page owner change failed: ${e.message}`);
      return false;
    });
    if (ok) owned++;
  }
  return { pageCount: PAGES.length, pagesOwnedByLeaver: owned, spaceKey: space.key };
}

// Step 5: the "Employee departure" request. The issue-created trigger builds the plan.
// As the app, raised on behalf of the admin: a Jira-side app cannot get the person's
// Jira Service Management consent from a Jira page (found on the dev site, ADR 0006).
export async function demoRequest({ leaver }, me) {
  const app = api.asApp();
  try {
    const rt = await ensureRequestType(app);
    await setConfig(rt);
    const req = await createRequest(app, {
      ...rt,
      raiseOnBehalfOf: me,
      summary: `Departure: ${leaver.name}`,
      description: `Leaver: ${leaver.name}\nLast day: ${inDays(21)}\n${TAG}`,
    });
    const { siteUrl } = await getConfig();
    return { requestKey: req.issueKey, requestUrl: req._links?.agent || (siteUrl ? `${siteUrl}/browse/${req.issueKey}` : '') };
  } catch (e) {
    rethrowAuth(e);
    console.warn(`demo request failed: ${e.message}`);
    return { requestError: e.message.slice(0, 200) };
  }
}
