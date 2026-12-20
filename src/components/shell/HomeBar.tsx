import { useRef, type FormEvent } from 'react';
import { recipientOf } from '../../engine/agent/recipient';
import { useRecipientThread } from '../../engine/agent/useThread';
import { ArrowRight, Paperclip, X } from '../ui/icons';
import { setComposer, setUi, useStore } from '../../store/store';
import { agentAccepts } from '../../engine/agent/agentUtils';
import { attachFiles } from '../../engine/actions';
import { FONT_ACCEPT, fontById } from '../../engine/fontFiles';
import { DOC_ACCEPT, detectDocumentFormat, docById } from '../../engine/documentFiles';
import { sendAgentMessage } from '../../engine/agent/runtime';
import { SPACES, openSpace } from './navModel';

/** The Home prompt: submitting opens Studio and sends the message there. Same guard as the Composer: not while the agent is busy. */
export function HomeBar() {
  const sessionId = useStore((s) => s.activeSessionId);
  const text = useStore((s) => s.ui.homeDrafts?.[s.activeSessionId]) ?? '';
  const setText = (value: string) => setUi((u) => ({ homeDrafts: { ...u.homeDrafts, [sessionId]: value } }));
  const fileRef = useRef<HTMLInputElement>(null);
  const busy = useRecipientThread(sessionId, undefined, (a) => a.busy, false); // the agent that would take this message
  const attachments = useStore((s) => s.composer.attachments);
  const assets = useStore((s) => s.assets);
  const live = attachments.filter((id) => assets[id] || fontById(id) || docById(id));
  // The Composer's rule: not busy, and text or attachments. The draft is cleared only when the send is accepted (checked fresh, not from the render).
  const canSend = !busy && (text.trim().length > 0 || live.length > 0);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!canSend || !agentAccepts(sessionId, recipientOf(sessionId).id)) return;
    const message = text.trim();
    setText('');
    openSpace(SPACES[0]);
    void sendAgentMessage(message);
  };

  return <form className="home-bar-wrap" onSubmit={submit}>
    <div className="home-bar">
      <input className="home-bar-input" value={text} onChange={(e) => setText(e.target.value)} placeholder="Describe what you want to make..." aria-label="Describe what you want to make" />
      <button type="submit" className="home-bar-go" disabled={!canSend} aria-label="Send to Studio"><ArrowRight size={18} /></button>
    </div>
    <div className="home-bar-row">
      <button type="button" className="home-chip" onClick={() => fileRef.current?.click()}><Paperclip size={14} />Attach</button>
      <input ref={fileRef} type="file" hidden multiple accept={`image/*,video/mp4,video/webm,audio/*,${FONT_ACCEPT},${DOC_ACCEPT}`} onChange={(e) => {
        const files = [...(e.target.files ?? [])];
        e.target.value = '';
        if (files.length) {
          if (files.some((f) => detectDocumentFormat(f) !== null)) setComposer({ mode: 'agent' });
          void attachFiles(files);
        }
      }} />
      <p className="home-bar-helper">The agent plans it and asks before spending</p>
    </div>
    {live.length > 0 && <ul className="home-bar-files" aria-label="Attached files">
      {live.map((id) => <li key={id}><span>{assets[id] ? assets[id].name || assets[id].kind : docById(id)?.name ?? fontById(id)?.name}</span>
        <button type="button" aria-label="Remove" onClick={() => setComposer((c) => ({ attachments: c.attachments.filter((a) => a !== id) }))}><X size={12} /></button>
      </li>)}
    </ul>}
  </form>;
}
