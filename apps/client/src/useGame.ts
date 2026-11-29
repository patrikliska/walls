import type { BuildingType, ProposalAction, VoteChoice } from "@hradby/rules";
import type {
  Credentials,
  DefenseRequest,
  HouseView,
  LiveMessage,
  LoanRequest,
  LiveTopic,
  OrderPlacedView,
  OrderRequest,
  RetinueRequest,
  ShareOfferRequest,
  ShareTradeRequest,
} from "@hradby/shared";
import { useAtomValue, useSetAtom } from "jotai";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiRequestError } from "./api.ts";
import type { MessageKey } from "./i18n/index.ts";
import {
  actionErrorAtom,
  cityAtom,
  councilAtom,
  houseAtom,
  influenceAtom,
  loansAtom,
  marketAtom,
  meAtom,
  receiveHouseAtom,
  regionAtom,
  replayAtom,
  resetGameAtom,
  seasonAtom,
  treasuryAtom,
  warAtom,
} from "./state.ts";

const errorKey = (error: unknown): MessageKey =>
  error instanceof ApiRequestError ? `error.${error.code}` : "error.network";

/** Loads who is signed in; returns sign-in, sign-up, join and sign-out actions. */
export function useSession() {
  const setMe = useSetAtom(meAtom);
  const reset = useSetAtom(resetGameAtom);
  const [error, setError] = useState<MessageKey | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    api.me().then(setMe, () => setMe(null));
  }, [setMe]);

  const run = useCallback(
    async (action: () => ReturnType<typeof api.me>) => {
      setPending(true);
      setError(null);
      try {
        setMe(await action());
      } catch (e) {
        setError(errorKey(e));
      } finally {
        setPending(false);
      }
    },
    [setMe],
  );

  return {
    error,
    pending,
    login: (c: Credentials) => run(() => api.login(c)),
    register: (c: Credentials) => run(() => api.register(c)),
    join: (houseName: string, cityId?: string) => run(() => api.join(cityId ? { houseName, cityId } : { houseName })),
    found: (houseName: string, cityName: string, site: number) => run(() => api.found({ houseName, cityName, site })),
    logout: async () => {
      await api.logout().catch(() => {});
      reset();
      setMe(null);
    },
  };
}

export type LoadState = "loading" | "ready" | "failed";

const RECONNECT_MS = [1000, 2000, 5000, 10_000];

/**
 * Loads the game state and keeps it fresh: the server pushes "changed" messages over WebSocket
 * (architecture rule 1: the client only displays what the server says).
 */
export function useGameData(): { state: LoadState; reload: () => void } {
  const setCity = useSetAtom(cityAtom);
  const setHouse = useSetAtom(receiveHouseAtom);
  const setTreasury = useSetAtom(treasuryAtom);
  const setMarket = useSetAtom(marketAtom);
  const setCouncil = useSetAtom(councilAtom);
  const setWar = useSetAtom(warAtom);
  const setRegion = useSetAtom(regionAtom);
  const setSeason = useSetAtom(seasonAtom);
  const setInfluence = useSetAtom(influenceAtom);
  const setLoans = useSetAtom(loansAtom);
  const setMe = useSetAtom(meAtom);
  const house = useAtomValue(houseAtom);
  const city = useAtomValue(cityAtom);
  const [state, setState] = useState<LoadState>("loading");
  const [attempt, setAttempt] = useState(0);

  const refresh = useCallback(
    async (topics: readonly LiveTopic[]) => {
      await Promise.all([
        topics.includes("city") && api.city().then(setCity),
        topics.includes("house") && api.house().then(setHouse),
        topics.includes("treasury") && api.treasury().then(setTreasury),
        topics.includes("market") && api.market().then(setMarket),
        topics.includes("council") && api.council().then(setCouncil),
        topics.includes("war") && api.war().then(setWar),
        topics.includes("region") && api.region().then(setRegion),
        topics.includes("season") && api.season().then(setSeason),
        topics.includes("influence") && api.influence().then(setInfluence),
        topics.includes("loans") && api.loans().then(setLoans),
      ]);
    },
    [setCity, setHouse, setTreasury, setMarket, setCouncil, setWar, setRegion, setSeason, setInfluence, setLoans],
  );

  const refreshRef = useRef(refresh);
  useEffect(() => {
    refreshRef.current = refresh;
  }, [refresh]);

  useEffect(() => {
    let cancelled = false;
    let socket: WebSocket | null = null;
    let retry: ReturnType<typeof setTimeout> | null = null;
    let failures = 0;
    const all: LiveTopic[] = ["city", "house", "treasury", "market", "council", "war", "region", "season", "influence", "loans"];

    refreshRef.current(all).then(
      () => !cancelled && setState("ready"),
      () => !cancelled && setState("failed"),
    );

    const connect = () => {
      const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      socket = new WebSocket(`${protocol}//${window.location.host}/ws`);
      socket.addEventListener("open", () => {
        // Anything may have changed while we were disconnected.
        if (failures > 0) void refreshRef.current(all).catch(() => {});
        failures = 0;
      });
      socket.addEventListener("message", (event) => {
        const message = JSON.parse(String(event.data)) as LiveMessage;
        // Treasury income depends on every house, so refresh it with any change.
        if (message.type !== "changed") return;
        // A season ended: a new world starts and the player has to join it, so who they are is asked again.
        if (message.topics.includes("season")) {
          void api.me().then(setMe, () => {});
          return;
        }
        void refreshRef.current([...message.topics, "treasury"]).catch(() => {});
      });
      socket.addEventListener("close", () => {
        if (cancelled) return;
        retry = setTimeout(connect, RECONNECT_MS[Math.min(failures, RECONNECT_MS.length - 1)]);
        failures += 1;
      });
    };
    connect();

    return () => {
      cancelled = true;
      if (retry) clearTimeout(retry);
      socket?.close();
    };
  }, [attempt, setMe]);

  // Refresh right when a construction finishes or a resource runs out, since rates change then.
  const nextChange = nextChangeOf(house);
  useEffect(() => {
    if (nextChange === null || house === null) return;
    const delay = Math.max(0, nextChange - house.asOf) + 250;
    const timer = setTimeout(() => void refreshRef.current(["house", "city", "treasury"]).catch(() => {}), delay);
    return () => clearTimeout(timer);
  }, [nextChange, house]);

  const reload = useCallback(() => {
    setState("loading");
    setAttempt((n) => n + 1);
  }, []);

  // An exiled house (M8) wakes up in its camp: asking who it is again starts the game afresh in the camp (the
  // game is keyed by the house's city), with everything loaded anew and the socket listening to the camp.
  const movedTo = house && city && house.cityId !== city.id ? house.cityId : null;
  useEffect(() => {
    if (movedTo !== null) void api.me().then(setMe, () => {});
  }, [movedTo, setMe]);

  return { state, reload };
}

function nextChangeOf(house: HouseView | null): number | null {
  if (!house) return null;
  const times = [house.nextChangeAt, ...house.buildings.map((b) => b.completesAt)].filter((t): t is number => t !== null);
  return times.length === 0 ? null : Math.min(...times);
}

export function useActions() {
  const setHouse = useSetAtom(receiveHouseAtom);
  const setCouncil = useSetAtom(councilAtom);
  const setTreasury = useSetAtom(treasuryAtom);
  const setCity = useSetAtom(cityAtom);
  const setMarket = useSetAtom(marketAtom);
  const setWar = useSetAtom(warAtom);
  const setReplay = useSetAtom(replayAtom);
  const setInfluence = useSetAtom(influenceAtom);
  const setLoans = useSetAtom(loansAtom);
  const setError = useSetAtom(actionErrorAtom);
  const [pending, setPending] = useState(false);

  const run = useCallback(
    async <T,>(action: () => Promise<T>, after: (result: T) => Promise<void> | void): Promise<T | null> => {
      setPending(true);
      setError(null);
      try {
        const result = await action();
        await after(result);
        return result;
      } catch (error) {
        setError(errorKey(error));
        return null;
      } finally {
        setPending(false);
      }
    },
    [setError],
  );

  const afterConstruction = async (house: HouseView) => {
    setHouse(house);
    setCity(await api.city());
  };

  // Shares move silver and influence, and a takeover moves plots and buildings: refresh all of it.
  const afterShares = async () => {
    const [influence, house, city, council] = await Promise.all([api.influence(), api.house(), api.city(), api.council()]);
    setInfluence(influence);
    setHouse(house);
    setCity(city);
    setCouncil(council);
  };

  // A loan moves silver between two houses.
  const afterLoan = async () => {
    const [loans, house] = await Promise.all([api.loans(), api.house()]);
    setLoans(loans);
    setHouse(house);
  };

  return {
    pending,
    requestLoan: (body: LoanRequest) => run(() => api.requestLoan(body), afterLoan),
    fundLoan: (loanId: string) => run(() => api.fundLoan(loanId), afterLoan),
    repayLoan: (loanId: string) => run(() => api.repayLoan(loanId), afterLoan),
    withdrawLoan: (loanId: string) => run(() => api.withdrawLoan(loanId), afterLoan),
    buyShares: (body: ShareTradeRequest) => run(() => api.buyShares(body), afterShares),
    sellShares: (body: ShareTradeRequest) => run(() => api.sellShares(body), afterShares),
    offerShares: (body: ShareOfferRequest) => run(() => api.offerShares(body), afterShares),
    acceptOffer: (offerId: string, count: number) => run(() => api.acceptOffer(offerId, count), afterShares),
    withdrawOffer: (offerId: string) => run(() => api.withdrawOffer(offerId), afterShares),
    declareLord: () => run(() => api.declareLord(), afterShares),
    build: (plotId: string, type: BuildingType) => run(() => api.build({ plotId, type }), afterConstruction),
    upgrade: (buildingId: string) => run(() => api.upgrade(buildingId), afterConstruction),
    placeOrder: (order: OrderRequest) =>
      run(
        () => api.placeOrder(order),
        async (placed: OrderPlacedView) => {
          setHouse(placed.house);
          setMarket(await api.market());
        },
      ),
    propose: (action: ProposalAction) =>
      run(
        () => api.propose(action),
        async () => setCouncil(await api.council()),
      ),
    vote: (proposalId: string, choice: VoteChoice) =>
      run(
        () => api.vote(proposalId, choice),
        async ({ resolved }) => {
          setCouncil(await api.council());
          if (resolved) {
            const [city, house, treasury] = await Promise.all([api.city(), api.house(), api.treasury()]);
            setCity(city);
            setHouse(house);
            setTreasury(treasury);
          }
        },
      ),
    changeRetinue: (body: RetinueRequest) =>
      run(
        () => api.retinue(body),
        async (house: HouseView) => {
          setHouse(house);
          setWar(await api.war());
        },
      ),
    setDefense: (body: DefenseRequest) =>
      run(
        () => api.defense(body),
        async (house: HouseView) => {
          setHouse(house);
          setWar(await api.war());
        },
      ),
    contribute: (campaignId: string, men: number) =>
      run(
        () => api.contribute(campaignId, men),
        async () => setWar(await api.war()),
      ),
    /** Loads a siege log and starts replaying it. */
    replay: (campaignId: string) =>
      run(
        () => api.siege(campaignId),
        (siege) => setReplay({ siege, step: 0, playing: true }),
      ),
    cancelOrder: (orderId: string) =>
      run(
        () => api.cancelOrder(orderId),
        async (house: HouseView) => {
          setHouse(house);
          setMarket(await api.market());
        },
      ),
  };
}
