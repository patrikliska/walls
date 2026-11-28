import type { LiveMessage, LiveTopic } from "@hradby/shared";

interface Socket {
  send(data: string): void;
  readonly readyState: number;
}

const OPEN = 1;

export interface Change {
  cityId: string;
  /** Topics every client in the city should refresh. */
  city?: LiveTopic[];
  /** Houses whose own state changed; their clients refresh "house". */
  houses?: string[];
}

/**
 * Pushes "something changed" messages to connected clients, who then fetch what they need.
 * In-process only; several server instances would need Postgres LISTEN/NOTIFY.
 */
export class LiveHub {
  private readonly byCity = new Map<string, Set<Socket>>();
  private readonly byHouse = new Map<string, Set<Socket>>();

  add(socket: Socket, cityId: string, houseId: string): () => void {
    const join = (map: Map<string, Set<Socket>>, key: string) => {
      const set = map.get(key) ?? new Set();
      set.add(socket);
      map.set(key, set);
      return () => {
        set.delete(socket);
        if (set.size === 0) map.delete(key);
      };
    };
    const leaveCity = join(this.byCity, cityId);
    const leaveHouse = join(this.byHouse, houseId);
    return () => {
      leaveCity();
      leaveHouse();
    };
  }

  publish(change: Change): void {
    const topics = new Map<Socket, Set<LiveTopic>>();
    const add = (socket: Socket, topic: LiveTopic) => {
      const set = topics.get(socket) ?? new Set();
      set.add(topic);
      topics.set(socket, set);
    };
    for (const socket of this.byCity.get(change.cityId) ?? []) {
      for (const topic of change.city ?? []) add(socket, topic);
    }
    for (const houseId of change.houses ?? []) {
      for (const socket of this.byHouse.get(houseId) ?? []) add(socket, "house");
    }
    for (const [socket, set] of topics) {
      if (socket.readyState !== OPEN) continue;
      const message: LiveMessage = { type: "changed", topics: [...set] };
      socket.send(JSON.stringify(message));
    }
  }

  connections(): number {
    let count = 0;
    for (const set of this.byHouse.values()) count += set.size;
    return count;
  }
}
