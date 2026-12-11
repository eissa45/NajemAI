/**
 * The 196-agent catalog of the five Najem companies.
 *
 * A copy of backend/resources/data/najem-agent-catalog.json, the file Laravel's
 * AgentCatalogService reads. Edit agents there and copy the file here;
 * tests/najem.test.cjs fails if the two copies differ.
 */
import raw from '../../data/najem-agent-catalog.json';
import type { Agent, AgentCatalog, Company, CompanyId, Skill } from '../../types/automation';

export const NAJEM_CATALOG = raw as AgentCatalog;

export const AGENTS_CATALOG: Agent[] = NAJEM_CATALOG.agents;

export const COMPANIES: Company[] = NAJEM_CATALOG.companies;

export const EXPECTED_AGENT_COUNT = 196;

export const SKILLS: Skill[] = NAJEM_CATALOG.skills;

const SKILL_BY_ID = new Map(SKILLS.map(skill => [skill.id, skill]));

export function findSkill(id: string): Skill | undefined {
  return SKILL_BY_ID.get(id);
}

/** A skill's name in the page's language. */
export function skillName(id: string, locale: string): string {
  const skill = SKILL_BY_ID.get(id);
  return skill ? (locale === 'en' ? skill.name_en : skill.name_ar) : id;
}

export function agentsByCompany(company: CompanyId): Agent[] {
  return AGENTS_CATALOG.filter(agent => agent.company === company);
}

export function findAgent(id: string): Agent | undefined {
  return AGENTS_CATALOG.find(agent => agent.id === id);
}

/** An agent's skills as one short line, in the page's language. */
export function agentSkills(ids: string[] | undefined, locale: string): string {
  return (ids ?? []).map(id => skillName(id, locale)).join(locale === 'en' ? ', ' : '، ');
}
