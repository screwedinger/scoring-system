import { useState, useEffect } from "react";
export const phases = {
  IDLE: "Ready",
  POUNCING: "Pounce",
  BOUNCING: "Bounce",
  POUNCE_REVIEW: "Review",
  QUESTION_END: "Complete",
};
export function useClock() {
  const [now, set] = useState(Date.now);
  useEffect(() => {
    const id = setInterval(() => set(Date.now()), 200);
    return () => clearInterval(id);
  }, []);
  return now;
}
