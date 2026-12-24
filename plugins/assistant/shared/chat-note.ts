/**
 * The chat-note grammar now lives in the base (`shared/conversation/chat-note/`, ADR-0133, req-877); the
 * Assistant's files keep importing it from here.
 */
export * from '../../../shared/conversation/chat-note/index.js';
