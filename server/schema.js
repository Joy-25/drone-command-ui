// Shared definitions: what a parser must extract from a sentence, and the controller catalogue.
import { z } from 'zod';

import { CONTROLLERS } from '../shared/controllers.js';

export { CONTROLLERS };
export const CONTROLLER_IDS = Object.keys(CONTROLLERS);

// What every parser (Claude, local model, rules) returns. null = not stated in the sentence.
export const ParsedCommand = z.object({
  dx_m: z.number().nullable().describe('Signed displacement along x in metres; null if x is not mentioned'),
  dy_m: z.number().nullable().describe('Signed displacement along y in metres; null if y is not mentioned'),
  dz_m: z.number().nullable().describe('Signed displacement along z in metres (up = +); null if z is not mentioned'),
  controller: z.enum(CONTROLLER_IDS).nullable().describe('Controller type; null if not stated'),
  cable_length_m: z.number().nullable().describe('Cable/rope length in metres if stated, else null'),
  payload_mass_kg: z.number().nullable().describe('Payload mass in kg if stated, else null'),
  risk_estimation: z.boolean().describe('True if the user asks for risk, safety, uncertainty or probability'),
  max_risk_ratio: z.number().nullable().describe('Acceptable risk ratio as a fraction 0-1 (5% -> 0.05) if stated, else null'),
  notes: z.string().describe('Short note on assumptions or ambiguities; empty string if none'),
});

export const SYSTEM_PROMPT = `You convert one spoken or typed command for a quadrotor drone carrying a suspended payload into parameters.
Rules:
- Motion is a 3D displacement (dx_m, dy_m, dz_m) in metres, signed. "x-axis 10 m" -> dx_m = 10. "negative y 5 m" -> dy_m = -5.
  Several axes can appear in one command ("3 m in x and 2 m up" -> dx_m = 3, dz_m = 2). Axes not mentioned are null.
  Body words: forward=+x, backward=-x, left=+y, right=-y, up=+z, down=-z (say so in notes when you used this mapping).
- Dictated text may spell numbers out ("five meters" -> 5) and contain fillers ("uh") or slips ("shaker" for "shaper"); ignore them.
- Convert units to metres (cm, ft, km). Do not confuse the travel distance with the cable length.
- controller, from the user's words:
  unshaped = no / without input shaper, unshaped, pure PID, P-PID, baseline;
  nonrobust = non-robust / nominal / ZV input shaper;
  robust = robust / ZVD input shaper;
  minimax = minimax shaper; gsa = global sensitivity (GSA) shaper; gsa_shapley = Shapley-constrained GSA shaper.
  If the user corrects themselves ("no shaper ... no, let's use a robust shaper"), use the last choice and say so in notes.
  If the user asks for an input shaper but names no type, use robust (the safe default) and say in notes that it was assumed.
- risk_estimation: true if the user asks about risk, safety, uncertainty, probability or Monte Carlo, or gives a risk ratio.
- max_risk_ratio: the acceptable risk the user states, as a fraction (5% -> 0.05). null if not stated.
- Use null for anything not stated. Apart from the case above, never guess the controller.`;
