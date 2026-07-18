"use client";

import type { Interrupt } from "@ag-ui/core";
import { CircleAlert, MessageCircleQuestion } from "lucide-react";
import { useState, type FormEvent } from "react";

export type InterruptResponse = { status: "resolved"; payload?: unknown } | { status: "cancelled" };

/** Approval interrupts carry a confirmation reason or an `approved` boolean response schema. */
function isApprovalInterrupt(interrupt: Interrupt): boolean {
  if (/approv|permission|confirm/i.test(interrupt.reason)) return true;
  const properties = interrupt.responseSchema?.properties as Record<string, { type?: string }> | undefined;
  return properties?.approved?.type === "boolean";
}

function questionPayloadKey(interrupt: Interrupt): string {
  const properties = interrupt.responseSchema?.properties;
  if (properties && typeof properties === "object") {
    const keys = Object.keys(properties);
    if (keys.length === 1) return keys[0];
  }
  return "response";
}

interface InterruptDisplay {
  title?: string;
  body?: string;
  sections?: Array<{ title?: string; body?: string; items?: string[] }>;
}

function interruptDisplay(interrupt: Interrupt): InterruptDisplay {
  const metadata = interrupt.metadata ?? {};
  const sections = Array.isArray(metadata.sections) ? metadata.sections as InterruptDisplay["sections"] : undefined;
  return {
    title: typeof metadata.title === "string" ? metadata.title : undefined,
    body: typeof metadata.body === "string" ? metadata.body : undefined,
    sections,
  };
}

function ApprovalCard({ interrupt, disabled, onRespond }: {
  interrupt: Interrupt;
  disabled: boolean;
  onRespond: (response: InterruptResponse) => void;
}) {
  const [requestingChanges, setRequestingChanges] = useState(false);
  const [feedback, setFeedback] = useState("");
  const display = interruptDisplay(interrupt);
  const submitFeedback = (event: FormEvent) => {
    event.preventDefault();
    onRespond({ status: "resolved", payload: { approved: false, feedback: feedback.trim() || undefined } });
  };
  return (
    <section aria-label="Approval required" className="interrupt-panel-card">
      <div className="interrupt-panel-heading"><CircleAlert size={16} /><span>Approval required</span></div>
      <p className="interrupt-panel-message">{interrupt.message ?? interrupt.reason}</p>
      {display.body && display.body !== interrupt.message ? <p className="interrupt-panel-body">{display.body}</p> : null}
      {display.sections?.map((section, index) => (
        <div className="interrupt-panel-section" key={index}>
          {section.title ? <div className="interrupt-panel-section-title">{section.title}</div> : null}
          {section.body ? <p>{section.body}</p> : null}
          {section.items?.length ? <ul>{section.items.map((item, itemIndex) => <li key={itemIndex}>{item}</li>)}</ul> : null}
        </div>
      ))}
      {requestingChanges ? (
        <form className="interrupt-panel-form" onSubmit={submitFeedback}>
          <textarea
            aria-label="Requested changes"
            autoFocus
            disabled={disabled}
            onChange={(event) => setFeedback(event.target.value)}
            placeholder="What should change?"
            value={feedback}
          />
          <div className="interrupt-panel-actions">
            <button className="button secondary" disabled={disabled} onClick={() => setRequestingChanges(false)} type="button">Back</button>
            <button className="button primary" disabled={disabled} type="submit">Send feedback</button>
          </div>
        </form>
      ) : (
        <div className="interrupt-panel-actions">
          <button className="button secondary" disabled={disabled} onClick={() => setRequestingChanges(true)} type="button">Request changes</button>
          <button className="button primary" disabled={disabled} onClick={() => onRespond({ status: "resolved", payload: { approved: true } })} type="button">Approve</button>
        </div>
      )}
    </section>
  );
}

function QuestionCard({ interrupt, disabled, onRespond }: {
  interrupt: Interrupt;
  disabled: boolean;
  onRespond: (response: InterruptResponse) => void;
}) {
  const [answer, setAnswer] = useState("");
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!answer.trim()) return;
    onRespond({ status: "resolved", payload: { [questionPayloadKey(interrupt)]: answer.trim() } });
  };
  return (
    <section aria-label="Agent question" className="interrupt-panel-card">
      <div className="interrupt-panel-heading"><MessageCircleQuestion size={16} /><span>The agent needs your input</span></div>
      <p className="interrupt-panel-message">{interrupt.message ?? interrupt.reason}</p>
      <form className="interrupt-panel-form" onSubmit={submit}>
        <textarea
          aria-label="Response"
          disabled={disabled}
          onChange={(event) => setAnswer(event.target.value)}
          placeholder="Type your response…"
          value={answer}
        />
        <div className="interrupt-panel-actions">
          <button className="button secondary" disabled={disabled} onClick={() => onRespond({ status: "cancelled" })} type="button">Cancel</button>
          <button className="button primary" disabled={disabled || !answer.trim()} type="submit">Continue</button>
        </div>
      </form>
    </section>
  );
}

/**
 * Replaces the chat composer while the agent is paused on pending interrupts.
 * Responses are collected per interrupt and submitted together once every
 * interrupt is answered, matching the run-resume contract: approvals resolve
 * with `{ approved: true }` or `{ approved: false, feedback }`, questions
 * resolve with their single schema property.
 */
export function PendingInterruptPanel({ interrupts, busy, onResume }: {
  interrupts: Interrupt[];
  busy: boolean;
  onResume: (responses: Record<string, InterruptResponse>) => void;
}) {
  const [responses, setResponses] = useState<Record<string, InterruptResponse>>({});
  const respond = (interrupt: Interrupt) => (response: InterruptResponse) => {
    const next = { ...responses, [interrupt.id]: response };
    setResponses(next);
    if (interrupts.every((item) => next[item.id])) onResume(next);
  };
  return (
    <div className="interrupt-panel">
      {interrupts.map((interrupt) => {
        if (responses[interrupt.id]) {
          return (
            <section className="interrupt-panel-card answered" key={interrupt.id}>
              <div className="interrupt-panel-heading"><span>Response ready</span></div>
              <p className="interrupt-panel-message">Answer the remaining requests to continue.</p>
            </section>
          );
        }
        return isApprovalInterrupt(interrupt)
          ? <ApprovalCard disabled={busy} interrupt={interrupt} key={interrupt.id} onRespond={respond(interrupt)} />
          : <QuestionCard disabled={busy} interrupt={interrupt} key={interrupt.id} onRespond={respond(interrupt)} />;
      })}
    </div>
  );
}
