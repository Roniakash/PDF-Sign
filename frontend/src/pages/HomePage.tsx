import React from 'react'
import { TOOL_TONES, ToolArt } from '../components/ToolArt'
import { MODULES } from '../modules'
import { navClick } from '../router'

/** Landing page at "/": every tool as a card that opens it. */
export const HomePage: React.FC = () => {
  return (
    <>
      <div className="home-intro">
        <h2>What do you want to do?</h2>
        <p>Choose a tool to get started.</p>
      </div>

      <ul className="home-grid">
        {MODULES.map((m) => {
          const tone = TOOL_TONES[m.icon]
          return (
            <li key={m.path}>
              <a
                href={m.path}
                className="home-card"
                onClick={navClick(m.path)}
                // each card carries its own colours: panel tint + accent
                style={{ '--tone-tint': tone.tint, '--tone-accent': tone.accent } as React.CSSProperties}
              >
                <span className="home-card-art">
                  <ToolArt name={m.icon} />
                </span>
                <span className="home-card-body">
                  <span className="home-card-title">{m.label}</span>
                  <span className="home-card-desc">{m.summary}</span>
                  <span className="home-card-arrow" aria-hidden="true">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                      <line x1="7" y1="17" x2="17" y2="7" />
                      <polyline points="8 7 17 7 17 16" />
                    </svg>
                  </span>
                </span>
              </a>
            </li>
          )
        })}
      </ul>
    </>
  )
}
