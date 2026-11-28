import { z } from 'zod';
import { defineCommand } from '../commands/types';
import { docCommand, docOf } from './commandKit';
import { assignDocProfile, convertDocProfile, inspectDocColor, setDocColorSetup } from '../color/docColor';
import { decodeBase64, listProfiles, registerProfile } from '../color/profiles';
import { COLOR_PRECISIONS, MISSING_PROFILE_POLICIES, RENDERING_INTENTS } from '../color/types';

/* Designer color management commands (ADR 0030, T1). Auto-discovered by src/engine/commands/index.ts. */

const none = z.object({}).strict();
const profileRef = z.string().trim().min(1).max(120);
const intentEnum = z.enum(RENDERING_INTENTS);

export const commands = [
  docCommand({
    id: 'designer.color.inspect',
    title: 'Inspect document color',
    description: 'Working profile, source profile, precision, missing-profile policy and effective channels of a document.',
    args: none,
    effect: 'read',
    undo: false,
    run: (on) => inspectDocColor(docOf(on)),
  }),
  docCommand({
    id: 'designer.color.setup',
    title: 'Set document color setup',
    description: 'Updates document precision, missing-profile policy, rendering intent or black-point compensation.',
    args: z.object({
      precision: z.enum(COLOR_PRECISIONS).optional(),
      missing_profile_policy: z.enum(MISSING_PROFILE_POLICIES).optional(),
      intent: intentEnum.optional(),
      bpc: z.boolean().optional(),
    }).strict(),
    effect: 'write',
    run: (on, args) => setDocColorSetup(on.session, on.doc, {
      ...(args.precision !== undefined ? { precision: args.precision } : {}),
      ...(args.missing_profile_policy !== undefined ? { missingProfilePolicy: args.missing_profile_policy } : {}),
      ...(args.intent !== undefined ? { intent: args.intent } : {}),
      ...(args.bpc !== undefined ? { bpc: args.bpc } : {}),
    }),
  }),
  docCommand({
    id: 'designer.color.assign',
    title: 'Assign color profile',
    description: 'Assigns a working ICC profile to the document while retaining exact sample values.',
    args: z.object({ profile: profileRef }).strict(),
    effect: 'write',
    run: (on, args) => assignDocProfile(on.session, on.doc, args.profile),
  }),
  docCommand({
    id: 'designer.color.convert',
    title: 'Convert color profile',
    description: 'Converts the document pixels and paint colors to a target RGB ICC profile via LittleCMS.',
    args: z.object({
      profile: profileRef,
      intent: intentEnum.optional(),
      bpc: z.boolean().optional(),
    }).strict(),
    effect: 'write',
    run: (on, args) => convertDocProfile(on.session, on.doc, args.profile, {
      ...(args.intent !== undefined ? { intent: args.intent } : {}),
      ...(args.bpc !== undefined ? { bpc: args.bpc } : {}),
    }),
  }),
  defineCommand({
    id: 'designer.color.profiles',
    title: 'List color profiles',
    description: 'Lists built-in CC0-1.0 ICC profiles and registered custom profiles with content hashes.',
    args: none,
    effect: 'read',
    needs: [],
    run: ({ on }) => {
      const deps = on.session && on.doc ? (() => { try { return docOf(on).color?.profileDeps; } catch { return undefined; } })() : undefined;
      return { profiles: listProfiles(deps) };
    },
  }),
  defineCommand({
    id: 'designer.color.profile_register',
    title: 'Register ICC profile',
    description: 'Validates and stores a custom ICC profile by SHA-256 content hash (`icc:<sha256>`).',
    args: z.object({
      base64: z.string().min(128).max(8_000_000),
      name: z.string().trim().min(1).max(80).optional(),
    }).strict(),
    effect: 'write',
    needs: [],
    run: async (_ctx, args) => registerProfile(decodeBase64(args.base64), args.name),
  }),
];
