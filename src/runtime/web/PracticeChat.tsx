import { useEffect, useRef, useState } from 'react';
import { REPLIES } from './replies';

interface Turn { readonly role: 'user' | 'assistant'; readonly text: string }

const WORDS_PER_TICK = 2;
const TICK_MS = 45;

/**
 * A stand-in chat page. Its markup carries the attributes ChatGPT's page has
 * (src/platforms/selectors/chatgpt-v1.ts), so the real adapter watches it unchanged.
 * There is no AI here: replies are written in advance.
 */
export function PracticeChat() {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [streaming, setStreaming] = useState(false);
  const [empty, setEmpty] = useState(true);
  const composer = useRef<HTMLDivElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setInterval>>(undefined);
  const replyCount = useRef(0);

  useEffect(() => { composer.current?.focus(); return () => clearInterval(timer.current); }, []);
  useEffect(() => { log.current?.scrollTo?.(0, log.current.scrollHeight); }, [turns]);

  const stop = () => { clearInterval(timer.current); setStreaming(false); };

  const send = () => {
    const box = composer.current;
    const text = box?.innerText.trim();
    if (!box || !text || streaming) return;
    box.textContent = '';
    setEmpty(true);
    setStreaming(true);
    const parts = REPLIES[replyCount.current++ % REPLIES.length].split(/(?<=\s)/);
    let shown = 0;
    setTurns((all) => [...all, { role: 'user', text }]);
    timer.current = setInterval(() => {
      const first = shown === 0;
      shown += WORDS_PER_TICK;
      const reply: Turn = { role: 'assistant', text: parts.slice(0, shown).join('') };
      setTurns((all) => [...(first ? all : all.slice(0, -1)), reply]);
      if (shown >= parts.length) stop();
    }, TICK_MS);
  };

  return (
    <main className="chat">
      <div className="chat-log" ref={log}>
        {turns.length === 0 && (
          <div className="chat-empty">
            <p>Practice chat</p>
            <p>Write a prompt the way you would in ChatGPT, then pause for a second or two. Cognis beside this is the real panel. The replies here are written in advance; no AI is connected.</p>
          </div>
        )}
        {turns.map((turn, i) => (
          <article key={i} data-testid={`conversation-turn-${i}`} className={`turn is-${turn.role}`}>
            <div data-message-author-role={turn.role}>{turn.text}</div>
          </article>
        ))}
      </div>
      <div className="composer">
        <div id="prompt-textarea" ref={composer} contentEditable="plaintext-only" suppressContentEditableWarning role="textbox" aria-multiline="true"
          aria-label="Your prompt" data-placeholder="Write a prompt" data-empty={empty}
          onInput={(e) => setEmpty(!e.currentTarget.innerText.trim())}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }} />
        {streaming
          ? <button type="button" data-testid="stop-button" onClick={stop}>Stop</button>
          : <button type="button" data-testid="send-button" disabled={empty} onClick={send}>Send</button>}
      </div>
    </main>
  );
}
