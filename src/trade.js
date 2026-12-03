import { countries } from './countries.js'
import flows from './tradeFlows.json'

export const tradeSource = 'https://www.cepii.fr/CEPII/en/bdd_modele/bdd_modele_item.asp?id=37'
export const overviewPartnerCount = 3
export const tradeColors = { overview: '#6a7977', export: '#286e61', import: '#a45738' }

export const rankedCountries = [...countries].sort((a, b) => b.gdp - a.gdp)
export const countryIndex = new Map(rankedCountries.map(({ code }, index) => [code, index]))

// BACI HS22 v202601, 2024. Sum of HS6 merchandise exports by direction, converted to US$ millions.
// https://www.cepii.fr/DATA_DOWNLOAD/baci/data/BACI_HS22_V202601.zip
const pairs = new Map()
for (const [exporter, importer, value] of flows) {
  const from = countryIndex.get(exporter)
  const to = countryIndex.get(importer)
  if (from === undefined || to === undefined || from === to || value <= 0) continue

  const source = Math.min(from, to)
  const target = Math.max(from, to)
  const key = `${source}:${target}`
  const pair = pairs.get(key) ?? { key, source, target, sourceExports: null, targetExports: null }
  const direction = from === source ? 'sourceExports' : 'targetExports'
  pair[direction] = (pair[direction] ?? 0) + value
  pairs.set(key, pair)
}

const links = [...pairs.values()].map((pair) => ({
  ...pair,
  total: (pair.sourceExports ?? 0) + (pair.targetExports ?? 0),
})).sort((a, b) => b.total - a.total)

export const largestDirectionalTrade = flows.reduce((largest, [, , value]) => Math.max(largest, value), 1)
export const linksByCountry = rankedCountries.map((_, index) => (
  links.filter(({ source, target }) => source === index || target === index)
))

export const overviewLinks = [...new Set(linksByCountry.flatMap((partners) => partners.slice(0, overviewPartnerCount)))]

export function partnerFlows(index) {
  return linksByCountry[index].map(({ source, target, sourceExports, targetExports }) => (
    source === index
      ? { country: rankedCountries[target], exports: sourceExports, imports: targetExports }
      : { country: rankedCountries[source], exports: targetExports, imports: sourceExports }
  ))
}
