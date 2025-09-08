import { EventConfig, Handlers } from 'motia';
import { z } from 'zod';

export const config: EventConfig = {
  type: 'event',
  name: 'NotifyRecommendations',
  description: 'Handles notifications for generated movie recommendations',
  flows: ['movie-moderation'],
  subscribes: ['recommendations-generated'],
  emits: [],
  input: z.object({
    movieId: z.string(),
    userId: z.string().optional(),
    reviewedMovie: z.string().optional(),
    reviewedMovieGenres: z.array(z.string()).optional(),
    recommendations: z.array(z.object({
      id: z.union([z.string(), z.number()]),
      title: z.string(),
      overview: z.string().optional(),
      posterPath: z.string().nullable().optional(),
      score: z.number().optional(),
      releaseDate: z.string().optional(),
      genreMatch: z.string().optional(),
      matchedGenres: z.array(z.string()).optional(),
    })).optional(),
    analysis: z.object({
      score: z.number(),
      isApproved: z.boolean(),
      reason: z.string().optional(),
    }).optional(),
    error: z.string().optional(),
    generatedAt: z.string(),
  }),
};

export const handler: Handlers['NotifyRecommendations'] = async (input, { logger }) => {
  const { 
    movieId, 
    userId, 
    reviewedMovie, 
    reviewedMovieGenres = [],
    recommendations = [],
    analysis,
    error,
  } = input;
  
  try {
    if (error) {
      logger.error('Error in recommendation generation', { 
        movieId, 
        userId, 
        error 
      });
      return;
    }

    if (!analysis?.isApproved) {
      logger.info('Skipping notification for unapproved review', { 
        movieId, 
        reason: analysis?.reason 
      });
      return;
    }

    // In a real application, you might:
    // 1. Send an email with recommendations
    // 2. Send a push notification
    // 3. Update a user's recommendation feed
    
    logger.info('Genre-based recommendations ready for user', {
      userId,
      movieId,
      reviewedMovie,
      reviewedMovieGenres,
      recommendationCount: recommendations?.length || 0,
      sentimentScore: analysis?.score,
      recommendationStrategies: recommendations?.map(r => r.genreMatch).filter(Boolean) || [],
    });



    // Example of what you might log or send to a notification service
    const notificationData = {
      type: 'movie_recommendations' as const,
      userId,
      movie: {
        id: movieId,
        title: reviewedMovie,
        genres: reviewedMovieGenres,
      },
      recommendations: (recommendations || []).map(rec => {
        // Type assertion to ensure TypeScript knows the shape of rec
        const recommendation = rec as {
          id: string | number;
          title: string;
          score?: number;
          genreMatch?: string;
          matchedGenres?: string[];
        };
        return {
          id: recommendation.id,
          title: recommendation.title,
          score: recommendation.score,
          recommendationReason: recommendation.genreMatch || 'unknown',
          genres: recommendation.matchedGenres || [],
        };
      }),
      timestamp: new Date().toISOString(),
    };

    logger.debug('Notification data prepared', notificationData);
    
    // Here you would typically call a notification service
    // await notificationService.send(notificationData);
    
  } catch (error) {
    logger.error('Error in notification handler', { 
      error, 
      movieId, 
      userId,
      hasRecommendations: Boolean(recommendations?.length)
    });
  }
};
