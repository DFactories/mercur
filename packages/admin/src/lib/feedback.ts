import { version } from "../../package.json"

const FEEDBACK_URL = "https://telemetry.mercurjs.com/feedback"

// Off unless the project calls `enableFeedback()` before it renders `App`:
// the box sends what the operator typed, and the page they were on, to
// upstream's server.
let enabled = false

export const enableFeedback = () => {
  enabled = true
}

export const isFeedbackEnabled = () => enabled

export const submitFeedback = async (message: string) => {
  const response = await fetch(FEEDBACK_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      message,
      surface: "admin",
      mercur_version: version,
      path: window.location.pathname,
    }),
  })

  if (!response.ok) {
    throw new Error(`Feedback request failed with ${response.status}`)
  }
}
