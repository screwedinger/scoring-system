import { useClock } from "./clock";
import { useState } from "react";
import Console from "./Console";
import { Guest, Host, Screen } from "./Rooms";
import { expire, fresh } from "./game";
import { useOffline } from "./store";

function Offline({ display }: { display: boolean }) {
  const { game, save, dispatch } = useOffline(),
    [error, setError] = useState("");
  const now = useClock(),
    b = expire(game.board, now);
  if (display)
    return (
      <Screen
        s={{
          ...b,
          now,
          direct: b.teams.find((t) => t.id === b.direct)!.name,
          teams: b.teams.map((t) => ({
            ...t,
            score: b.reveal ? t.score : undefined,
          })),
        }}
      />
    );
  return (
    <Console
      game={game}
      error={error}
      dispatch={(a) => {
        try {
          dispatch(a);
          setError("");
        } catch (e) {
          setError((e as Error).message);
        }
      }}
      reset={() => {
        save(fresh());
        localStorage.removeItem("quiz-session-details");
        localStorage.removeItem("quiz-session-metadata:" + game.session);
      }}
      controls={
        <>
          <a href="/host">Online rooms</a>
          <a target="_blank" rel="noreferrer" href="/?display=projector">
            Projector ↗
          </a>
        </>
      }
    />
  );
}
export default function App() {
  const [, route, code] = location.pathname.split("/");
  if (route === "host") return <Host />;
  if (code && ["join", "play", "display"].includes(route))
    return (
      <Guest
        code={code.toUpperCase()}
        display={route === "display"}
        joining={route === "join"}
      />
    );
  return (
    <Offline
      display={
        new URLSearchParams(location.search).get("display") === "projector"
      }
    />
  );
}
