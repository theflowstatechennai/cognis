import { EventBusContract } from '../../core/event-bus/types';
import { PromptEvents, ResponseEvents, SessionEvents } from '../../core/event-bus/registry';
import { Store } from './Store';

export interface AnswerState {
  /** The AI is writing right now. */
  readonly writing: boolean;
  /** Flags from the wording of the last finished answer; null until there is one. */
  readonly flags: readonly string[] | null;
}

const EMPTY: AnswerState = { writing: false, flags: null };

/** The last answer, as far as its wording shows. Never its text. */
export class AnswerStore extends Store<AnswerState> {
  private promptEventId: string | undefined;

  constructor(eventBus: EventBusContract) {
    super(EMPTY);
    const writing = (value: boolean) => () => this.set({ ...this.get(), writing: value });
    eventBus.subscribe(PromptEvents.SENT, (event) => {
      this.promptEventId = event.id;
      this.set(EMPTY);
    });
    eventBus.subscribe(ResponseEvents.STARTED, writing(true));
    eventBus.subscribe(ResponseEvents.COMPLETED, writing(false));
    eventBus.subscribe(ResponseEvents.ABANDONED, writing(false));
    eventBus.subscribe(ResponseEvents.ANALYSIS_COMPLETED, (event) => {
      const { promptEventId, flags } = event.payload;
      // An older answer finishing late must not replace the newer one.
      if (this.promptEventId && promptEventId && promptEventId !== this.promptEventId) return;
      this.set({ writing: false, flags });
    });
    eventBus.subscribe(SessionEvents.STARTED, () => this.set(EMPTY));
  }
}
