// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import 'fake-indexeddb/auto';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createSession, useStore } from '../src/store/store';
import { assignSessionsToProject, createProject, type Project } from '../src/store/projects';
import { ProjectDetailView } from '../src/components/projects/ProjectDetailView';

let host: HTMLDivElement;
let root: Root;
let project: Project;

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);

  const s = createSession('Alpha Launch Session');
  useStore.setState({
    sessions: { [s.id]: s },
    activeSessionId: s.id,
    assets: {},
    library: [],
    projects: {},
    documents: {},
  });
  project = createProject({ name: 'Q4 Campaign', description: 'Marketing folder' });
  assignSessionsToProject([s.id], project.id);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('ProjectDetailView per-tab search and empty states', () => {
  it('shows per-tab empty state when another tab has items, and "No matching items" when search misses the active tab', () => {
    act(() => {
      root.render(createElement(ProjectDetailView, { project, onBack: () => undefined, onEdit: () => undefined }));
    });

    // All tab shows the linked session
    expect(host.textContent).toContain('Alpha Launch Session');

    // Switch to Documents tab (project has 1 session, 0 documents)
    const docsTab = [...host.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find((b) =>
      b.textContent?.includes('Documents'),
    );
    expect(docsTab).toBeTruthy();
    act(() => { docsTab!.click(); });
    expect(host.textContent).toContain('No documents in this project');

    // Open search and search for "Alpha" (matches Sessions tab, NOT Documents tab)
    const searchBtn = host.querySelector<HTMLButtonElement>('[aria-label="Search"]');
    expect(searchBtn).toBeTruthy();
    act(() => { searchBtn!.click(); });
    const input = host.querySelector<HTMLInputElement>('.browser-search input');
    expect(input).toBeTruthy();
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(input, 'Alpha');
      input!.dispatchEvent(new Event('input', { bubbles: true }));
    });

    // Documents tab must show "No matching items" even though Sessions tab has 1 match
    expect(host.textContent).toContain('No matching items');
    expect(host.textContent).toContain('Nothing in documents matches “Alpha”.');
  });
});
