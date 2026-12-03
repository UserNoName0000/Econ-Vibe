import React, { useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { countries, gdpSource } from './countries.js'
import { Constellation, zoom } from './Constellation.jsx'
import { countryIndex, overviewPartnerCount, partnerFlows, tradeColors, tradeSource } from './trade.js'
import './style.css'

const countriesByName = [...countries].sort((a, b) => a.name.localeCompare(b.name))

function formatUsd(value) {
  if (value === null) return '—'
  if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(2)}T`
  if (value >= 1_000) return `$${(value / 1_000).toFixed(1)}B`
  if (value >= 1) return `$${value.toFixed(1)}M`
  return `$${(value * 1_000).toFixed(1)}K`
}

function TradeKey({ selected }) {
  return (
    <section className="trade-key" aria-labelledby="key-title">
      <h2 id="key-title" className="section-label">Reading the network</h2>
      {selected ? (
        <ul aria-label={`Trade directions for ${selected.name}`}>
          <li><span className="dot-swatch" style={{ background: tradeColors.export }} />Outgoing exports</li>
          <li><span className="dot-swatch" style={{ background: tradeColors.import }} />Incoming imports</li>
        </ul>
      ) : <p>Inspect a country to see its import and export colors.</p>}
      <p>Dots move from exporter to importer at a steady speed. More and larger dots show higher trade values.</p>
      <p>Stronger trade ties pull countries closer together. Larger shapes indicate higher GDP.</p>
    </section>
  )
}

function CountryTrade({ country, onSelect }) {
  const partners = partnerFlows(countryIndex.get(country.code)).slice(0, 5)
  return (
    <div className="country-trade" aria-live="polite">
      <p className="country-stats">
        <span>{country.region}</span>
        <span>GDP <strong>{formatUsd(country.gdp)}</strong></span>
      </p>
      <table>
        <caption>Top partners in this network</caption>
        <thead>
          <tr>
            <th scope="col">Partner</th>
            <th scope="col" style={{ color: tradeColors.export }}>Exports</th>
            <th scope="col" style={{ color: tradeColors.import }}>Imports</th>
          </tr>
        </thead>
        <tbody>
          {partners.map(({ country: partner, exports, imports }) => (
            <tr key={partner.code}>
              <th scope="row"><button type="button" onClick={() => onSelect(partner)}>{partner.name}</button></th>
              <td title={exports === null ? 'No recorded flow' : undefined}>{formatUsd(exports)}</td>
              <td title={imports === null ? 'No recorded flow' : undefined}>{formatUsd(imports)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="data-note">Goods exports and imports are from {country.name}’s perspective, in current US dollars.</p>
    </div>
  )
}

function App() {
  const [selected, setSelected] = useState(null)
  const [playing, setPlaying] = useState(true)
  const controls = useRef(null)

  return (
    <div className="atlas">
      <header className="site-header">
        <div className="brand">Econ Vibe</div>
        <div className="snapshot">IB Economics HL · Unit 4</div>
      </header>

      <main className="layout">
        <aside className="sidebar">
          <div className="intro">
            <h1>World <span>trade</span></h1>
            <p>2024 merchandise trade among {countries.length} economies.</p>
          </div>

          <TradeKey selected={selected} />

          <section className={selected ? 'inspect inspect-focused' : 'inspect'}>
            <label htmlFor="country-picker" className="section-label">Inspect a country</label>
            <select
              id="country-picker"
              value={selected?.code ?? ''}
              onChange={(event) => setSelected(countriesByName.find(({ code }) => code === event.target.value) ?? null)}
            >
              <option value="">All countries</option>
              {countriesByName.map(({ code, name }) => <option key={code} value={code}>{name}</option>)}
            </select>
            {selected
              ? <CountryTrade country={selected} onSelect={setSelected} />
              : <p className="data-note">The overview includes each country’s {overviewPartnerCount} largest trade links in this network. Select a country to see all its recorded links.</p>}
          </section>
        </aside>

        <section className="viewport" aria-label="3D merchandise trade network">
          <Constellation controls={controls} selected={selected} onSelect={setSelected} playing={playing} />
          <div className="viewport-footer">
            <p className="view-hint"><span>Drag to rotate</span><span>Scroll or pinch to zoom</span></p>
            <div className="view-controls" role="group" aria-label="Scene controls">
              <button type="button" className="flow-control" aria-label={playing ? 'Pause trade flows' : 'Play trade flows'}
                onClick={() => setPlaying(!playing)}>{playing ? 'Pause' : 'Play'}</button>
              <button type="button" aria-label="Zoom in" title="Zoom in" onClick={() => zoom(controls.current, 0.82)}>+</button>
              <button type="button" aria-label="Zoom out" title="Zoom out" onClick={() => zoom(controls.current, 1 / 0.82)}>−</button>
              <button type="button" aria-label="Reset view" title="Reset view" onClick={() => controls.current?.reset()}>↻</button>
            </div>
          </div>
        </section>
      </main>

      <footer className="site-footer">
        <span>{countries.length} countries</span>
        <div className="sources">
          <a href={tradeSource} target="_blank" rel="noreferrer" title="2024 merchandise trade from BACI HS22 v202601">CEPII BACI <span aria-hidden="true">↗</span></a>
          <a href={gdpSource} target="_blank" rel="noreferrer">World Bank GDP <span aria-hidden="true">↗</span></a>
          <a href="https://www.naturalearthdata.com/downloads/50m-cultural-vectors/50m-admin-0-countries-2/" target="_blank" rel="noreferrer">Natural Earth <span aria-hidden="true">↗</span></a>
        </div>
      </footer>
    </div>
  )
}

createRoot(document.getElementById('root')).render(<App />)
