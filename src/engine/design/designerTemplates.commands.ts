import { z } from 'zod';
import { defineCommand } from '../commands/types';
import { useStore } from '../../store/store';
import { docCommand, docOf } from './commandKit';
import { duplicateDoc, newArtboardLike } from './docPages';
import { newDocFromTemplate, saveDocAsTemplate, templatesOf } from '../libraryTemplate';

/*
 * Document templates and page creation as commands (ADR 0030 parity): save the document as a template, list templates, start a new
 * document from one, duplicate the document, and add an artboard like it. Same functions as the Document menu and the page icons
 * (libraryTemplate.ts, docPages.ts). Copying the page image to the system clipboard is not a command: it needs the browser
 * clipboard permission of a user gesture. Auto-discovered by commands/index.ts.
 */

const none = z.object({}).strict();
const templateThere = (id?: string) => (id && !templatesOf(useStore.getState().library).some((s) => s.id === id) ? `No template "${id}".` : true);

export const commands = [
  defineCommand({
    id: 'designer.template.list',
    title: 'List templates',
    description: 'The document templates in the Library. Returns {templates: [{id, name}]}.',
    args: none,
    effect: 'read',
    needs: [],
    run: () => ({ templates: templatesOf(useStore.getState().library).map((s) => ({ id: s.id, name: s.name })) }),
  }),
  docCommand({
    id: 'designer.template.save',
    title: 'Save as template',
    description: 'Saves the document as a template in the Library (the document itself stays unlinked from it). Returns {template}.',
    args: z.object({ name: z.string().trim().min(1).max(80) }).strict(),
    effect: 'write',
    undo: false,
    run: async (on, args) => { docOf(on); return { template: (await saveDocAsTemplate(on.session, on.doc, args.name)).id }; },
  }),
  defineCommand({
    id: 'designer.template.new_doc',
    title: 'New document from template',
    description: 'Creates a NEW document from a template (the template is not changed); it becomes the one on screen. Returns {doc}.',
    args: z.object({ template: z.string().min(1).max(80) }).strict(),
    effect: 'write',
    needs: ['session'],
    available: (_ctx, args) => templateThere(args?.template),
    run: async ({ on }, args) => {
      const why = templateThere(args.template);
      if (why !== true) throw new Error(why);
      return { doc: (await newDocFromTemplate(on.session!, args.template)).id };
    },
  }),
  docCommand({
    id: 'designer.doc.duplicate',
    title: 'Duplicate document',
    description: 'Adds a copy of the document (new ids, copied pixels, no Library link) named "<name> copy" and makes it the one on screen. Returns {doc}.',
    args: none,
    effect: 'write',
    undo: false,
    run: async (on) => {
      const copy = await duplicateDoc(on.session, on.doc);
      if (!copy) throw new Error('That document is not in this session.');
      return { doc: copy.id };
    },
  }),
  docCommand({
    id: 'designer.doc.new_artboard',
    title: 'New artboard like this',
    description: 'Adds a new empty document with the size, background and paint mode of this one and makes it the one on screen. Returns {doc}.',
    args: none,
    effect: 'write',
    undo: false,
    run: (on) => {
      const doc = newArtboardLike(on.session, on.doc);
      if (!doc) throw new Error('That document is not in this session.');
      return { doc: doc.id };
    },
  }),
];
