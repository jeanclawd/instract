export type TroubleKind = "engine" | "damaged" | "no-video" | "no-sound" | "codec" | "stuck" | "network" | "key" | "money" | "busy" | "long" | "provider";
/** Something that the user can understand. The detail is for the curious. */
export class Trouble extends Error {
  constructor(readonly kind: TroubleKind, readonly detail = "") {
    super(kind);
  }
}
