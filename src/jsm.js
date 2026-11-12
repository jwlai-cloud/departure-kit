// Jira Service Management: the "Employee departure" request type, the trigger's
// request lookup, the link comment and closing the request on sign-off (ADR 0003).
import { route, jira } from './atlassian.js';
import { DEPARTURE_REQUEST_TYPE, pickRequestType } from './lib/request.js';

const EXPERIMENTAL = { 'X-ExperimentalApi': 'opt-in' };

// -> { serviceDeskId, projectKey, requestTypeId } for the first service desk we can use.
// The request type the demo raises. Not created: creating one needs the granular
// write:requesttype:jira-service-management scope, and on the dev site adding the
// granular JSM scopes made every Teamwork Graph call fail with "User is not permitted to
// query this organization" (ADR 0006). So: an existing "Employee departure" type, else the
// best existing type whose required fields are only summary and description.
export async function ensureRequestType(client) {
  // An HR or people desk first, if the site has one.
  const desks = ((await jira(client, route`/rest/servicedeskapi/servicedesk?limit=50`)).values ?? []).sort((a, b) => Number(/human|\bhr\b|people/i.test(b.projectName)) - Number(/human|\bhr\b|people/i.test(a.projectName)));
  if (!desks.length) throw new Error('No Jira Service Management project on this site. Create a service project, then load demo data again.');
  const typesOf = async (desk) => (await jira(client, route`/rest/servicedeskapi/servicedesk/${desk.id}/requesttype?limit=100`, { headers: EXPERIMENTAL })).values ?? [];
  for (const desk of desks) {
    const found = (await typesOf(desk)).find((t) => t.name === DEPARTURE_REQUEST_TYPE);
    if (found) return { serviceDeskId: String(desk.id), projectKey: desk.projectKey, requestTypeId: String(found.id), requestTypeName: found.name };
  }
  const desk = desks[0];
  const candidates = [];
  for (const t of await typesOf(desk)) {
    const fields = (await jira(client, route`/rest/servicedeskapi/servicedesk/${desk.id}/requesttype/${t.id}/field`)).requestTypeFields ?? [];
    candidates.push({ id: String(t.id), name: t.name, required: fields.filter((f) => f.required).map((f) => f.fieldId) });
  }
  const pick = pickRequestType(candidates);
  if (!pick) throw new Error(`No request type in ${desk.projectName} can be raised with just a summary. Create an "${DEPARTURE_REQUEST_TYPE}" request type there, then load demo data again.`);
  return { serviceDeskId: String(desk.id), projectKey: desk.projectKey, requestTypeId: pick.id, requestTypeName: pick.name };
}

// -> { requestTypeId, requestTypeName, summary, description } or null for non-JSM issues.
export async function getRequest(client, issueKey) {
  let req;
  try {
    req = await jira(client, route`/rest/servicedeskapi/request/${issueKey}?expand=requestType`);
  } catch (e) {
    if ([400, 403, 404].includes(e.status)) return null;
    throw e;
  }
  const issue = await jira(client, route`/rest/api/3/issue/${issueKey}?fields=summary,description,reporter`);
  return {
    requestTypeId: String(req.requestTypeId),
    requestTypeName: req.requestType?.name ?? '',
    summary: issue.fields.summary,
    description: issue.fields.description,
    reporterId: issue.fields.reporter?.accountId ?? '',
  };
}

// A request type made by the API has only a summary field, so description is sent only if
// the type has one. The leaver is read from the summary ("Departure: <name>") either way.
export async function createRequest(client, { serviceDeskId, requestTypeId, summary, description, raiseOnBehalfOf }) {
  const fields = (await jira(client, route`/rest/servicedeskapi/servicedesk/${serviceDeskId}/requesttype/${requestTypeId}/field`)).requestTypeFields ?? [];
  const hasDescription = fields.some((f) => f.fieldId === 'description');
  return jira(client, route`/rest/servicedeskapi/request`, {
    body: { serviceDeskId, requestTypeId, requestFieldValues: { summary, ...(hasDescription && description ? { description } : {}) }, ...(raiseOnBehalfOf ? { raiseOnBehalfOf } : {}) },
  });
}

// Public comment, so HR sees it on the portal as well.
export const commentOnRequest = (client, issueKey, body) =>
  jira(client, route`/rest/servicedeskapi/request/${issueKey}/comment`, { body: { body, public: true } });

// Close the request on sign-off. Picks the first transition that looks like done.
export async function resolveRequest(client, issueKey) {
  const ts = (await jira(client, route`/rest/servicedeskapi/request/${issueKey}/transition`)).values ?? [];
  const t = ts.find((x) => /resolve|done|complete|close/i.test(x.name));
  if (!t) return null;
  await jira(client, route`/rest/servicedeskapi/request/${issueKey}/transition`, { body: { id: t.id, additionalComment: { body: 'Handover signed off in Departure Kit.' } } });
  return t.name;
}
