"use client";

import { useEffect, useState } from "react";
import {
  getConnectivitySnapshot,
  subscribeConnectivity,
  type ConnectivitySnapshot,
} from "@/lib/offline/connectivity";

export function useOnlineStatus(): {
  isOnline: boolean;
  wasOffline: boolean;
} {
  const [state, setState] = useState<ConnectivitySnapshot>(() => getConnectivitySnapshot());

  useEffect(() => subscribeConnectivity(setState), []);

  return { isOnline: state.isOnline, wasOffline: state.wasOffline };
}
