import { FollowUpAnswer, JOINING_DATE_ANSWERS, MUTUAL_INTEREST_ANSWERS, RepeatBusinessAnswer, SHOP_CHECK_ANSWERS, TIME_CHANGE_ANSWERS } from '../follow-up.constants';

export class CompleteFollowUpTaskDto {
  callRecordId!: string;
  /** A repeat-business task takes one of REPEAT_BUSINESS_ANSWERS, a time-change task TIME_CHANGE_ANSWERS, a mutual-interest task MUTUAL_INTEREST_ANSWERS; every other task one of FOLLOW_UP_ANSWERS. */
  answer!: FollowUpAnswer | RepeatBusinessAnswer | (typeof TIME_CHANGE_ANSWERS)[number] | (typeof JOINING_DATE_ANSWERS)[number] | (typeof MUTUAL_INTEREST_ANSWERS)[number] | (typeof SHOP_CHECK_ANSWERS)[number];
  answerBusinessId?: string;
  notes?: string;
  /**
   * With answer 'working_elsewhere' on a job seeker's task: true records that he found a
   * job on his own (profile closed, no ₹499 refund).
   */
  foundOwnJob?: boolean;
  /** With answer 'new_date_agreed' on a joining-date task: the new joining day (YYYY-MM-DD). The placement moves to it and both people are told. */
  newJoiningDate?: string;
}
