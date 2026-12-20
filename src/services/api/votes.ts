import { apiRequest } from "@/services/api/client";

export async function submitVote(payload: {
  tournamentId: string;
  matchId: string;
  teamVoted: string;
  doubled?: boolean;
}) {
  return apiRequest<{ voteId: string; doubled: boolean; movedDouble: boolean }>("/api/votes", {
    method: "POST",
    body: payload,
  });
}
