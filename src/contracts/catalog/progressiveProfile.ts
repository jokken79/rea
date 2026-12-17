import { z } from "zod";

export const progressiveProfileSchema = z.enum(["hot-cold", "minimal"]);
export type ProgressiveProfile = z.infer<typeof progressiveProfileSchema>;
