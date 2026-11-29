import React from "react";
import { Sparkles, SendHorizontal } from "lucide-react";
import { suggestedPromptsByRole } from "../../lib/constants";
import { useActions } from "../../context/ActionsContext.js";

// Phase 3 view #3 — the "ai" (Kozman AI chat) view (docs/phase3-architecture.md).
//
// This view owns NO state. `messages` (the chat thread), `chatInput` and `chatBusy` are ALL App-owned
// and arrive as props; `sendChatMessage` closes over them and stays App-side, reached through the
// stable ActionsContext.
//
// WHY (this view previously owned all three, and it was a REGRESSION — see
// docs/phase3-ai-revisit-fix-evidence.md): App never unmounts, but this view is mounted as
// {activePage === "ai" && ...}, so it DOES. Owning the thread here destroyed the entire conversation
// on every navigation away and back — measured, 3 messages -> 1, resetting to the welcome message,
// with no persistence layer to recover it from. The original extraction reasoned the atoms were
// "view-local" because only this view reads them. That inference is wrong: usage locality is not
// lifetime locality. Only a revisit measurement catches it; every static check passed.
//
// `roleKey` is a primitive, the props are stable useState values/setters, and actions are stable, so
// React.memo still bails on unrelated App renders.
//
// STUB NOTE: sendChatMessage posts to the server-side stub `/nexora-ai/chat` (the AI is not wired to
// Odoo yet — a logged backlog item). Unchanged here; wiring the stub is out of scope.

function getSuggestedPrompts(roleKey) {
  return suggestedPromptsByRole[roleKey] || suggestedPromptsByRole.default;
}

const AiView = React.memo(function AiView({ roleKey, messages, chatInput, setChatInput, chatBusy }) {
  const { sendChatMessage } = useActions();

  return (
    <section className="chat-page">
      <div className="chat-thread">
        {messages.map((message) => (
          <article className={`chat-message ${message.role}`} key={message.id}>
            <div className="avatar">{message.role === "assistant" ? <Sparkles size={17} /> : "You"}</div>
            <div className="bubble">
              <p>{message.answer}</p>
              {message.bullets?.length > 0 && (
                <ul>
                  {message.bullets.map((bullet) => (
                    <li key={bullet}>{bullet}</li>
                  ))}
                </ul>
              )}
              {message.sources?.length > 0 && (
                <div className="sources">
                  {message.sources.map((source) => (
                    <span key={source}>{source}</span>
                  ))}
                </div>
              )}
            </div>
          </article>
        ))}
        {chatBusy && (
          <article className="chat-message assistant">
            <div className="avatar"><Sparkles size={17} /></div>
            <div className="bubble"><p>Reviewing audits, contracts, and documents...</p></div>
          </article>
        )}
      </div>

      <div className="prompt-strip">
        {getSuggestedPrompts(roleKey).map((prompt) => (
          <button key={prompt} onClick={() => sendChatMessage(prompt)}>{prompt}</button>
        ))}
      </div>

      <form
        className="chat-composer"
        onSubmit={(event) => {
          event.preventDefault();
          sendChatMessage();
        }}
      >
        <input
          value={chatInput}
          onChange={(event) => setChatInput(event.target.value)}
          placeholder={roleKey === "odoo_user" ? "Ask about your tasks, deadlines, or projects" : "Ask AI about audits, contracts, or documents"}
        />
        <button type="submit" disabled={chatBusy || !chatInput.trim()} aria-label="Send message">
          <SendHorizontal size={18} />
        </button>
      </form>
    </section>
  );
});

export default AiView;
