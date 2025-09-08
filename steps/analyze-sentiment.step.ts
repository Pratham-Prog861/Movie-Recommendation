import { EventConfig, Handlers } from 'motia';
import { z } from 'zod';
import { tmdbService } from '../services/tmdb.service';

// Simple in-memory cache for demonstration
const sentimentCache = new Map<string, { score: number; timestamp: number }>();

// Simple sentiment analysis function (replace with a real NLP service for production)
function analyzeSentiment(text: string): { score: number; isApproved: boolean; reason?: string } {
  const lowerText = text.toLowerCase();
  
  // Check for inappropriate content
  const inappropriateWords = ['hate', 'terrible', 'awful', 'boring', 'worst'];
  const hasInappropriateContent = inappropriateWords.some(word => 
    lowerText.includes(word)
  );

  if (hasInappropriateContent) {
    return { 
      score: 0.2, 
      isApproved: false, 
      reason: 'Review contains inappropriate language' 
    };
  }

  // Simple sentiment scoring (very basic implementation)
  const positiveWords = ['great', 'amazing', 'love', 'excellent', 'best'];
  const negativeWords = ['bad', 'poor', 'disappointing', 'waste'];

  let score = 0.5; // Neutral
  
  positiveWords.forEach(word => {
    if (lowerText.includes(word)) score += 0.1;
  });
  
  negativeWords.forEach(word => {
    if (lowerText.includes(word)) score -= 0.1;
  });

  // Keep score between 0 and 1
  score = Math.max(0, Math.min(1, score));
  
  return {
    score,
    isApproved: score > 0.3, // Simple threshold for approval
    reason: score > 0.3 ? undefined : 'Review is too negative or lacks substance'
  };
}

export const config: EventConfig = {
  type: 'event',
  name: 'AnalyzeSentiment',
  description: 'Analyzes sentiment of movie reviews and checks for inappropriate content',
  flows: ['movie-moderation'],
  subscribes: ['review-moderated'],
  emits: ['review-analyzed'],
  input: z.object({
    movieId: z.string(),
    reviewText: z.string(),
    userId: z.string().optional(),
    timestamp: z.string(),
  }),
};

type InputType = z.infer<typeof config.input>;

export const handler = async (
  input: InputType, 
  { logger, emit }: { 
    logger: { 
      info: (message: string, meta?: any) => void, 
      debug: (message: string, meta?: any) => void,
      warn: (message: string, meta?: any) => void,
      error: (message: string, meta?: any) => void 
    }, 
    emit: (event: { topic: string, data: any }) => Promise<void>
  }
) => {
  const { movieId, reviewText, userId, timestamp } = input;
  
  try {
    logger.info('Analyzing review sentiment', { movieId, userId });
    
    // Check cache first
    const cacheKey = `${movieId}:${userId || 'anonymous'}:${reviewText.length}`;
    const cachedResult = sentimentCache.get(cacheKey);
    
    let analysisResult;
    
    if (cachedResult && (Date.now() - cachedResult.timestamp < 3600000)) { // 1 hour cache
      analysisResult = { score: cachedResult.score };
      logger.debug('Using cached sentiment analysis', { cacheKey });
    } else {
      // Perform sentiment analysis
      analysisResult = analyzeSentiment(reviewText);
      
      // Update cache
      sentimentCache.set(cacheKey, {
        score: analysisResult.score,
        timestamp: Date.now(),
      });
    }

    // Get movie details for context
    let movieDetails = null;
    try {
      movieDetails = await tmdbService.getMovieDetails(movieId);
    } catch (error) {
      logger.warn('Failed to fetch movie details', { movieId, error });
    }

    // Emit event with analysis results
    await emit({
      topic: 'review-analyzed',
      data: {
        movieId,
        userId,
        reviewText,
        timestamp,
        analysis: {
          ...analysisResult,
          movieTitle: movieDetails?.title,
          analyzedAt: new Date().toISOString(),
        },
      }
    });

    logger.info('Review analysis complete', { 
      movieId, 
      userId,
      isApproved: analysisResult.isApproved,
      score: analysisResult.score,
    });

  } catch (error) {
    logger.error('Error in sentiment analysis', { 
      error,
      movieId,
      userId,
      reviewPreview: reviewText.substring(0, 50) + (reviewText.length > 50 ? '...' : ''),
    });
    
    // Emit error event
    await emit({
      topic: 'review-analyzed',
      data: {
        movieId,
        userId,
        reviewText,
        timestamp,
        error: 'Failed to analyze review',
      }
    });
  }
};
