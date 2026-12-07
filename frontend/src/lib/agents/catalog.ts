/**
 * The 149-agent catalog of the three Najem companies.
 *
 * A copy of backend/resources/data/najem-agent-catalog.json, the file Laravel's
 * AgentCatalogService reads. Edit agents there and copy the file here;
 * tests/najem.test.cjs fails if the two copies differ.
 */
import raw from '../../data/najem-agent-catalog.json';
import type { Agent, AgentCatalog, Company, CompanyId } from '../../types/automation';

export const NAJEM_CATALOG = raw as AgentCatalog;

export const AGENTS_CATALOG: Agent[] = NAJEM_CATALOG.agents;

export const COMPANIES: Company[] = NAJEM_CATALOG.companies;

export const EXPECTED_AGENT_COUNT = 149;

export function agentsByCompany(company: CompanyId): Agent[] {
  return AGENTS_CATALOG.filter(agent => agent.company === company);
}

export function findAgent(id: string): Agent | undefined {
  return AGENTS_CATALOG.find(agent => agent.id === id);
}
