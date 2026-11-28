import React from 'react'

interface HowItWorksProps {
  steps: string[]
}

/** Short numbered steps shown in a tool's action card. */
export const HowItWorks: React.FC<HowItWorksProps> = ({ steps }) => (
  <div className="how">
    <p className="how-title">How it works</p>
    <ol className="how-list">
      {steps.map((step, i) => (
        <li key={i}>
          <span className="how-num" aria-hidden="true">
            {i + 1}
          </span>
          <span>{step}</span>
        </li>
      ))}
    </ol>
  </div>
)
