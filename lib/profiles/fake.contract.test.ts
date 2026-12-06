import { randomUUID } from "node:crypto";
import { describeProfileRepositoryContract } from "./repository.contract";
import { makeFakeProfileDeps } from "./testing/fake";

describeProfileRepositoryContract("in-memory fake", async () => {
  const deps = makeFakeProfileDeps();
  return {
    profiles: deps.profiles,
    newUser: async () => {
      const id = randomUUID();
      deps.addProfile(id);
      return id;
    },
    refer: async (inviteeId, inviterId) => {
      deps.state.profiles.get(inviteeId)!.referredBy = inviterId;
    },
  };
});
