import { ConflictException } from '@nestjs/common';

/** 409 OUTCOME_REQUIRED: the agent must pick the outcome of this answered call before the next one. */
export function outcomeRequiredError(callRecordId: string, code: string): ConflictException {
  return new ConflictException({
    statusCode: 409,
    code: 'OUTCOME_REQUIRED',
    message: 'Pick the outcome of your last call before the next one.',
    callRecordId,
    callCode: code,
  });
}
