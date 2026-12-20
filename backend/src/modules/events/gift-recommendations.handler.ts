import { BedrockRuntimeClient, ConverseCommand } from '@aws-sdk/client-bedrock-runtime';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { z } from 'zod';
import { loadEnv } from '../../config/env';
import { AppError, handle } from '../../shared/http';
import { principalFromEvent } from '../auth/identity';
import { assertEventScope, getEventRecord, mainTable, requireEventParticipant, vaultTable } from './event-access';
import { DynamoMatchingRepository } from './matching.repository';
import { MatchingService } from './matching.service';
import { DynamoParticipantRepository } from './participant.repository';
import { DynamoQuestionnaireRepository } from './questionnaire.repository';
import { QuestionnaireService } from './questionnaire.service';

const responseSchema = z.object({
  recommendations: z.array(z.object({
    title: z.string().trim().min(2).max(100),
    idea: z.string().trim().min(10).max(350),
    estimatedPrice: z.number().int().positive(),
  }).strict()).min(3).max(5),
}).strict();

const bedrock = new BedrockRuntimeClient({ maxAttempts: 3, retryMode: 'standard' });

export const handleGiftRecommendations = async (event: APIGatewayProxyEventV2): Promise<unknown> => {
  const principal = principalFromEvent(event);
  const { orgId, eventId } = event.pathParameters ?? {};
  if (!eventId) throw new AppError(400, 'INVALID_REQUEST', 'Event id is required.');
  const record = await getEventRecord(eventId);
  assertEventScope(orgId, record);
  await requireEventParticipant(eventId, principal);
  if (!record.activeDrawId || !['revealed', 'completed'].includes(String(record.revealState))) {
    throw new AppError(409, 'ASSIGNMENT_NOT_AVAILABLE', 'Gift recommendations are available after the Host starts the assignment reveal.');
  }
  const env = loadEnv();
  if (!env.BEDROCK_MODEL_ID) throw new AppError(503, 'BEDROCK_NOT_CONFIGURED', 'Gift recommendations are not configured for this environment.');
  const main = mainTable();
  const vault = vaultTable();
  const participants = new DynamoParticipantRepository(main);
  const matching = new MatchingService(
    new DynamoMatchingRepository(main, vault),
    participants,
    undefined,
    new QuestionnaireService(new DynamoQuestionnaireRepository(main, vault)),
  );
  const assignment = await matching.getMyAssignment(eventId, record, principal.userId);
  if (assignment.recipientQuestionnaireStatus !== 'SHARED' || !assignment.recipientQuestionnaire) {
    return { status: assignment.recipientQuestionnaireStatus, recommendations: [] };
  }

  const answers = assignment.recipientQuestionnaire;
  const preferences = {
    interests: answers.interests,
    otherInterests: answers.interestsOther,
    categories: answers.preferredGiftCategories,
    otherCategories: answers.preferredGiftCategoriesOther,
    colours: answers.favouriteColours,
    hobbies: answers.hobbies,
    avoid: answers.giftCategoriesToAvoid,
    avoidDetails: answers.giftAvoidanceDetails,
    additionalInformation: answers.additionalInformation,
  };
  const min = Math.max(0, assignment.minBudget);
  const max = Math.max(min, assignment.maxBudget);
  try {
    const result = await bedrock.send(new ConverseCommand({
      modelId: env.BEDROCK_MODEL_ID,
      system: [{ text: 'Suggest thoughtful Secret Santa gift ideas using only the provided consented preferences and event budget. Do not name real stores, claim current availability, infer sensitive traits, or repeat names or personal identifiers. Exclude every listed avoid item. Return only valid JSON matching {"recommendations":[{"title":string,"idea":string,"estimatedPrice":integer}]}, with 3 to 5 ideas and every price inside the supplied budget.' }],
      messages: [{ role: 'user', content: [{ text: JSON.stringify({ currency: assignment.currency ?? 'INR', budget: { min, max }, preferences }) }] }],
      inferenceConfig: { maxTokens: 650, temperature: 0.35 },
    }));
    const text = result.output?.message?.content?.flatMap((block) => block.text ? [block.text] : []).join('') ?? '';
    const json = text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1);
    const parsed = responseSchema.parse(JSON.parse(json));
    const recommendations = parsed.recommendations.filter((idea) => idea.estimatedPrice >= min && idea.estimatedPrice <= max);
    if (recommendations.length < 3) throw new Error('Model response did not provide enough in-budget recommendations.');
    return { status: 'SHARED', currency: assignment.currency ?? 'INR', minBudget: min, maxBudget: max, recommendations };
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(503, 'RECOMMENDATIONS_UNAVAILABLE', 'Gift recommendations are temporarily unavailable. Please try again later.');
  }
};

export const handler = handle(handleGiftRecommendations);
