import { Injectable, Logger } from '@nestjs/common';
import { BusyGate } from '../../common/busy-gate';
import { PrismaService } from '../../common/prisma/prisma.service';
import { withoutPrivateNumbers } from '../app-chat/app-chat.constants';
import { CV_INSTRUCTIONS, CV_SCHEMA, CvReading, readCvAnswer, readableCv } from './sales-bot-cv.rules';
import { PHOTO_INSTRUCTIONS, PHOTO_SCHEMA, PhotoReading, readPhotoAnswer, readablePhoto } from './sales-bot-photos.rules';
import { REPLY_SCHEMA } from './sales-bot-prompt';
import { REVIEW_SCHEMA } from './sales-bot-review.rules';
import { SMALL_MODEL, SalesReply, costMicros, pickModel, readReply, spellOutDates, spendLimits } from './sales-bot.rules';

const API_URL = 'https://api.anthropic.com/v1/messages';
const API_VERSION = '2026-10-21';
const TIMEOUT_MS = 45_000;
/** Room for the model's own thinking as well as the short answer. */
const MAX_TOKENS = 3000;
/** Learning thinks about many chats at once. */
const STUDY_TOKENS = 8000;
/** Reviews of finished chats stop this far before the money limit: what is left is for answering people. */
const REVIEW_RESERVE_MICROS = 5_000_000;

export interface ChatTurn {
  from: 'person' | 'us';
  text: string;
}

export interface BrainRequest {
  /** Null for the owner's practice chat. */
  chatId: string | null;
  playbook: string;
  /** Every open job: the same for everybody, so it is kept by the AI company like the playbook. Empty for a business. */
  jobs: string;
  /** What is true for this one person now, and any note for this turn. */
  sheet: string;
  turns: ChatTurn[];
  careful: boolean;
}

export type BrainAnswer = { reply: SalesReply; model: string } | { reply: null; why: 'limit' | 'no_key' | 'failed' };

export type PhotoAnswer = { reading: PhotoReading } | { reading: null; why: 'limit' | 'no_key' | 'failed' };

export type ReviewAnswer = { review: object; model: string } | { review: null; why: 'limit' | 'no_key' | 'failed' };

interface ApiAnswer {
  stop_reason?: string;
  content?: { type: string; text?: string }[];
  usage?: { input_tokens?: number; cache_creation_input_tokens?: number; cache_read_input_tokens?: number; output_tokens?: number };
}

/**
 * The only place the sales bot talks to the AI company (Anthropic). It sends the playbook, what is known about this one person
 * and the last messages (long numbers and codes removed), and gets back one answer in a fixed shape. With the switch
 * sales_bot_photos on it also sends a photo to be read for a payment (readPhoto), and with sales_bot_reviews a finished chat to be
 * reviewed (review). Every call is written down with its cost, and the spending limit is read from those rows before each call.
 */
@Injectable()
export class SalesBotBrainService {
  private readonly logger = new Logger(SalesBotBrainService.name);
  private readonly gate = new BusyGate(20, 200);

  constructor(private readonly prisma: PrismaService) {}

  private key(): string | null {
    return process.env.ANTHROPIC_API_KEY?.trim() || null;
  }

  get hasKey(): boolean {
    return this.key() !== null;
  }

  async spentMicros(): Promise<number> {
    return (await this.prisma.salesBotCall.aggregate({ _sum: { costMicros: true } }))._sum.costMicros ?? 0;
  }

  /** False once the money limit is reached: no new chat starts and running ones go to the team. */
  async mayAnswer(): Promise<boolean> {
    return this.hasKey && (await this.spentMicros()) < spendLimits().stopMicros;
  }

  async ask(request: BrainRequest): Promise<BrainAnswer> {
    const key = this.key();
    if (!key) return { reply: null, why: 'no_key' };
    const model = pickModel({ careful: request.careful, spentMicros: await this.spentMicros(), limits: spendLimits() });
    if (!model) return { reply: null, why: 'limit' };

    const messages: { role: 'user' | 'assistant'; content: string }[] = [];
    for (const turn of request.turns) {
      const role = turn.from === 'person' ? 'user' : 'assistant';
      const content = withoutPrivateNumbers(spellOutDates(turn.text));
      const last = messages[messages.length - 1];
      if (last?.role === role) last.content += `\n${content}`;
      else if (messages.length || role === 'user') messages.push({ role, content });
    }
    if (messages[messages.length - 1]?.role !== 'user') messages.push({ role: 'user', content: '(no new message)' });

    const answer = await this.call(key, request.chatId, {
      model,
      max_tokens: MAX_TOKENS,
      output_config: { effort: 'low', format: { type: 'json_schema', schema: REPLY_SCHEMA } },
      system: [
        { type: 'text', text: request.playbook, cache_control: { type: 'ephemeral' } },
        ...(request.jobs ? [{ type: 'text', text: request.jobs, cache_control: { type: 'ephemeral' } }] : []),
        { type: 'text', text: `THIS PERSON\n${request.sheet}` },
      ],
      messages,
    });
    const reply = answer === null ? null : readReply(answer);
    return reply ? { reply, model } : { reply: null, why: 'failed' };
  }

  /**
   * One photo from a chat, read for a payment (owner, 29 Dec 2026, switch sales_bot_photos). The whole picture goes to the AI
   * company; digits must be read right, so the careful model looks at it while the money allows. Nothing of it is logged.
   */
  async readPhoto(chatId: string | null, photo: { contentType: string; data: Buffer }, now: Date): Promise<PhotoAnswer> {
    const key = this.key();
    if (!key) return { reading: null, why: 'no_key' };
    const type = readablePhoto(photo);
    if (!type) return { reading: null, why: 'failed' };
    const model = pickModel({ careful: true, spentMicros: await this.spentMicros(), limits: spendLimits() });
    if (!model) return { reading: null, why: 'limit' };
    const answer = await this.call(key, chatId, {
      model,
      max_tokens: MAX_TOKENS,
      output_config: { effort: 'low', format: { type: 'json_schema', schema: PHOTO_SCHEMA } },
      system: [{ type: 'text', text: PHOTO_INSTRUCTIONS }],
      messages: [{ role: 'user', content: [
        { type: 'image', source: { type: 'base64', media_type: type, data: photo.data.toString('base64') } },
        { type: 'text', text: 'Read this photo.' },
      ] }],
    });
    const reading = answer === null ? null : readPhotoAnswer(answer, now);
    return reading ? { reading } : { reading: null, why: 'failed' };
  }

  /** One file from a chat, read as a CV (owner, 30 Dec 2026, switch sales_bot_cv). Null: no CV, or it could not be read. Nothing of it is logged. */
  async readCv(chatId: string | null, file: { data: Buffer }): Promise<CvReading | null> {
    const key = this.key();
    const cv = readableCv(file);
    if (!key || !cv || !pickModel({ careful: false, spentMicros: await this.spentMicros(), limits: spendLimits() })) return null;
    const content = cv.kind === 'text'
      ? { type: 'text', text: `THE FILE\n${cv.text}` }
      : { type: cv.kind === 'pdf' ? 'document' : 'image', source: { type: 'base64', media_type: cv.mediaType, data: cv.data } };
    const answer = await this.call(key, chatId, {
      model: SMALL_MODEL,
      max_tokens: MAX_TOKENS,
      output_config: { effort: 'low', format: { type: 'json_schema', schema: CV_SCHEMA } },
      system: [{ type: 'text', text: CV_INSTRUCTIONS }],
      messages: [{ role: 'user', content: [content, { type: 'text', text: 'Read this file.' }] }],
    });
    return answer === null ? null : readCvAnswer(answer);
  }

  /** Is there money for looking back? Never the last $5: people who write now come first. */
  async mayReview(): Promise<boolean> {
    return this.hasKey && (await this.spentMicros()) < spendLimits().stopMicros - REVIEW_RESERVE_MICROS;
  }

  /**
   * One finished chat, read again by the small model (owner, 29 Dec 2026, switch sales_bot_reviews). `input` comes from
   * reviewInput, which has taken long numbers, codes and links out. The answer is still to be checked (readReview).
   */
  async review(chatId: string, instructions: string, input: string, timeoutMs: number): Promise<ReviewAnswer> {
    const key = this.key();
    if (!key) return { review: null, why: 'no_key' };
    if (!(await this.mayReview())) return { review: null, why: 'limit' };
    const review = await this.call(key, chatId, {
      model: SMALL_MODEL,
      max_tokens: MAX_TOKENS,
      output_config: { effort: 'low', format: { type: 'json_schema', schema: REVIEW_SCHEMA } },
      system: [{ type: 'text', text: instructions }],
      messages: [{ role: 'user', content: input }],
    }, timeoutMs);
    return review !== null && typeof review === 'object' ? { review, model: SMALL_MODEL } : { review: null, why: 'failed' };
  }

  /**
   * A question about her own work (owner, 31 Dec 2026, switch sales_bot_learning): what to learn from a set of reviews, and whether a
   * lesson keeps the rules. No chat and no person in it. The careful model while the money allows; never the last $5.
   */
  async study(instructions: string, input: string, schema: object, timeoutMs: number): Promise<{ answer: object; model: string } | null> {
    const key = this.key();
    if (!key || !(await this.mayReview())) return null;
    const model = pickModel({ careful: true, spentMicros: await this.spentMicros(), limits: spendLimits() });
    if (!model) return null;
    const answer = await this.call(key, null, {
      model,
      max_tokens: STUDY_TOKENS,
      output_config: { effort: 'medium', format: { type: 'json_schema', schema } },
      system: [{ type: 'text', text: instructions }],
      messages: [{ role: 'user', content: input }],
    }, timeoutMs);
    return answer !== null && typeof answer === 'object' ? { answer, model } : null;
  }

  /** One call to the AI company, its cost written down. The JSON it answered, or null when there is nothing to use. */
  private async call(key: string, chatId: string | null, request: { model: string } & Record<string, unknown>, timeoutMs = TIMEOUT_MS): Promise<unknown> {
    try {
      const response = await this.gate.run(() => fetch(API_URL, {
        method: 'POST',
        signal: AbortSignal.timeout(timeoutMs),
        headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': API_VERSION },
        body: JSON.stringify(request),
      }));
      if (!response.ok) {
        this.logger.warn(`Sales bot not answering: HTTP ${response.status}`);
        return null;
      }
      const body = (await response.json()) as ApiAnswer;
      await this.writeDown(chatId, request.model, body.usage);
      if (body.stop_reason !== 'end_turn') {
        this.logger.warn(`Sales bot answer not usable: ${body.stop_reason ?? 'no reason given'}`);
        return null;
      }
      return JSON.parse((body.content ?? []).filter((b) => b.type === 'text').map((b) => b.text ?? '').join('')) as unknown;
    } catch (error) {
      this.logger.warn(`Sales bot not answering: ${(error as Error).name}`);
      return null;
    }
  }

  private async writeDown(chatId: string | null, model: string, usage: ApiAnswer['usage']) {
    const used = {
      input: usage?.input_tokens ?? 0,
      cacheWrite: usage?.cache_creation_input_tokens ?? 0,
      cacheRead: usage?.cache_read_input_tokens ?? 0,
      output: usage?.output_tokens ?? 0,
    };
    await this.prisma.salesBotCall.create({
      data: {
        chatId,
        model,
        inputTokens: used.input,
        cacheWriteTokens: used.cacheWrite,
        cacheReadTokens: used.cacheRead,
        outputTokens: used.output,
        costMicros: costMicros(model, used),
      },
    });
  }
}
