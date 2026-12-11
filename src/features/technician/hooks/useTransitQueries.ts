import {
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";

import {
  confirmTransitArrivalOnServer,
  refreshTransitMissionHistoryFromApi,
  refreshTransitMissionsFromApi,
} from "../utils/transitMissionStorage";
import { dispatchRelayMissionApi, swapRelayBatteryApi } from "../api/transitApi";
import { invalidateAfterTechnicianDispatch } from "./invalidateAfterDispatch";

import {
  technicianQueryKeys,
} from "./queryKeys";


const TRANSIT_POLL_INTERVAL_MS = 7_000;

export function useTransitMissionsQuery() {
  return useQuery({
    queryKey:
      technicianQueryKeys.transit(),
    queryFn:
      refreshTransitMissionsFromApi,
    // Poll /technician/fleet/incoming once every 7s while the page is active.
    // Relay confirmation marks incoming stale without an immediate refetch.
    staleTime: 5_000,
    gcTime: 10 * 60_000,
    refetchInterval:
      TRANSIT_POLL_INTERVAL_MS,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: false,
  });
}


export function useTransitHistoryQuery(enabled = true) {
  return useQuery({
    queryKey: [
      ...technicianQueryKeys.transit(),
      "history",
    ],
    queryFn: refreshTransitMissionHistoryFromApi,
    enabled,
    refetchOnWindowFocus: false,
    staleTime: 60_000,
    gcTime: 10 * 60_000,
  });
}

export function useConfirmTransitArrivalMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: confirmTransitArrivalOnServer,
    onSuccess: (_result, input) => {
      void Promise.all([
        queryClient.invalidateQueries({
          queryKey:
            technicianQueryKeys.transit(),
          // Relay UI already has the assigned battery. Mark the exact incoming
          // query stale without starting a GET; keep its regular polling.
          ...(input.relay ? { exact: true, refetchType: "none" as const } : {}),
        }),
        queryClient.invalidateQueries({
          queryKey:
            technicianQueryKeys.fleet(),
        }),
        queryClient.invalidateQueries({
          queryKey:
            technicianQueryKeys.batteries(),
        }),
        queryClient.invalidateQueries({
          queryKey:
            technicianQueryKeys.maintenanceAlerts(),
        }),
        // A final-hub drone receipt creates a pickup-pending order in BE.
        queryClient.invalidateQueries({
          queryKey: technicianQueryKeys.confirmations(),
        }),
        queryClient.invalidateQueries({ queryKey: [...technicianQueryKeys.transit(), "history"] }),
      ]);
    },
  });
}


export function useTransitBatterySwapMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (args: { missionId: string; newBatteryId?: string; proofImageUrl?: string }) =>
      swapRelayBatteryApi(args.missionId, {
        ...(args.newBatteryId ? { new_battery_id: args.newBatteryId } : {}),
        ...(args.proofImageUrl ? { proof_image_url: args.proofImageUrl } : {}),
      }),
    onSuccess: () => Promise.all([
      queryClient.invalidateQueries({ queryKey: technicianQueryKeys.transit() }),
      queryClient.invalidateQueries({ queryKey: technicianQueryKeys.batteries() }),
    ]),
  });
}

export function useTransitDispatchMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: string | { missionId: string; proofImageUrl: string }) =>
      typeof input === "string" ? dispatchRelayMissionApi(input) : dispatchRelayMissionApi(input.missionId, input.proofImageUrl),
    onSuccess: () => {
      // The new battery follows the drone; the removed battery stays at relay.
      // BE owns state transition and hub assignment. FE only refreshes.
      invalidateAfterTechnicianDispatch(queryClient);
    },
  });
}
