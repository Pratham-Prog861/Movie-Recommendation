import { ApiRouteConfig, Handlers } from 'motia';
import { z } from 'zod';

// Define the request body schema
const requestBodySchema = z.object({
  movieId: z.string().min(1, 'Movie ID is required'),
  reviewText: z.string().min(1, 'Review text is required'),
  userId: z.string().optional(),
});

export const config: ApiRouteConfig = {
  type: 'api',
  name: 'ModerateReview',
  description: 'API endpoint for submitting and moderating movie reviews',
  flows: ['movie-moderation'],
  method: 'POST',
  path: '/api/moderate-review',
  bodySchema: requestBodySchema,
  responseSchema: {
    200: z.object({
      status: z.literal('success'),
      data: z.object({
        isApproved: z.boolean(),
        moderationReason: z.string().optional(),
        recommendations: z.array(z.any()).optional(),
      }),
    }),
    400: z.object({
      status: z.literal('error'),
      error: z.string(),
    }),
  },
  emits: ['review-moderated'],
};

type RequestBody = z.infer<typeof requestBodySchema>;

export const handler = async (req: { body: RequestBody }, { logger, emit }: { 
  logger: { 
    info: (message: string, meta?: any) => void, 
    error: (message: string, meta?: any) => void 
  }, 
  emit: (event: { topic: string, data: any }) => Promise<void> 
}) => {
  try {
    const { movieId, reviewText, userId } = req.body;
    
    // Validate required fields
    if (!movieId || !reviewText) {
      throw new Error('movieId and reviewText are required');
    }
    
    logger.info('Received review for moderation', { 
      movieId,
      userId,
      reviewLength: reviewText?.length || 0,
    });

    // Emit event for async processing
    await emit({
      topic: 'review-moderated',
      data: {
        movieId,
        reviewText,
        userId,
        timestamp: new Date().toISOString(),
      }
    });

    // Return response in Motia format
    return {
      status: 200,
      body: {
        status: 'success',
        data: {
          isApproved: true, // Initial optimistic response
          moderationReason: 'Your review is being processed',
        },
      }
    };
  } catch (error) {
    logger.error('Error processing review', { error });
    // Return error response in Motia format
    return {
      status: 400,
      body: {
        status: 'error',
        error: 'Failed to process review',
      }
    };
  }
};
