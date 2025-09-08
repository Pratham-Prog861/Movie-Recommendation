import { EventConfig, Handlers } from 'motia';
import { z } from 'zod';
import { tmdbService } from '../services/tmdb.service';

// Schema for the analysis result
const analysisSchema = z.object({
  score: z.number(),
  isApproved: z.boolean(),
  reason: z.string().optional(),
  movieTitle: z.string().optional(),
  analyzedAt: z.string(),
});

export const config: EventConfig = {
  type: 'event',
  name: 'GenerateRecommendations',
  description: 'Generates movie recommendations based on the reviewed movie',
  flows: ['movie-moderation'],
  subscribes: ['review-analyzed'],
  emits: ['recommendations-generated'],
  input: z.object({
    movieId: z.string(),
    userId: z.string().optional(),
    reviewText: z.string(),
    timestamp: z.string(),
    analysis: analysisSchema,
    error: z.string().optional(),
  }),
};
type InputType = z.infer<typeof config.input>;

// Define the structure for recommended movies
interface RecommendedMovie {
  id: number;
  title: string;
  overview?: string;
  posterPath: string | null;
  score?: number;
  releaseDate?: string;
  genreMatch: string;
  matchedGenres: string[];
}

export const handler = async (
  input: InputType,
  { logger, emit }: { 
    logger: { 
      info: (message: string, meta?: any) => void, 
      warn: (message: string, meta?: any) => void,
      error: (message: string, meta?: any) => void,
      debug: (message: string, meta?: any) => void 
    }, 
    emit: (event: { topic: string, data: any }) => Promise<void> 
  }
) => {
  const { movieId, userId, analysis, reviewText } = input;
  
  try {
    logger.info('Generating genre-based recommendations', { movieId, userId });

    // If there was an error in analysis, we might want to handle it differently
    if (input.error) {
      logger.warn('Skipping recommendations due to analysis error', { 
        movieId, 
        error: input.error 
      });
      return;
    }

    // Only generate recommendations for approved reviews
    if (!analysis.isApproved) {
      logger.info('Skipping recommendations for unapproved review', { 
        movieId, 
        reason: analysis.reason 
      });
      return;
    }

    // Get movie details for the reviewed movie to understand its genres
    const reviewedMovie = await tmdbService.getMovieDetails(movieId);
    if (!reviewedMovie) {
      throw new Error('Could not fetch movie details');
    }

    logger.info('Reviewed movie details', {
      title: reviewedMovie.title,
      genreIds: reviewedMovie.genre_ids || [],
      genres: reviewedMovie.genres?.map(g => g.name) || []
    });

    // Get all available genres to map IDs to names
    const allGenres = await tmdbService.getGenres();
    
    // Extract genre information from the reviewed movie
    const movieGenreIds = reviewedMovie.genre_ids || reviewedMovie.genres?.map(g => g.id) || [];
    const genreNames = tmdbService.getGenreNames(movieGenreIds, allGenres);
    
    logger.info('Movie genres identified', {
      movieId,
      title: reviewedMovie.title,
      genreIds: movieGenreIds,
      genreNames: genreNames
    });

    let recommendedMovies: RecommendedMovie[] = [];
    
    if (movieGenreIds.length > 0) {
      // Strategy 1: Get movies from the same primary genre
      const primaryGenreId = movieGenreIds[0];
      logger.debug('Fetching movies from primary genre', { 
        genreId: primaryGenreId, 
        genreName: allGenres.find(g => g.id === primaryGenreId)?.name 
      });
      
      const genreBasedMovies = await tmdbService.getMoviesByGenre(primaryGenreId);
      
      // Filter out the reviewed movie and get top recommendations
      recommendedMovies = genreBasedMovies
        .filter(movie => movie.id.toString() !== movieId)
        .slice(0, 10) // Get more to allow for better selection
        .map(movie => ({
          id: movie.id,
          title: movie.title,
          overview: movie.overview,
          posterPath: movie.poster_path,
          score: movie.vote_average,
          releaseDate: movie.release_date,
          genreMatch: 'primary', // Indicate this matches the primary genre
          matchedGenres: tmdbService.getGenreNames(movie.genre_ids || [], allGenres)
        }));
      
      // Strategy 2: If we have multiple genres and less than 5 recommendations,
      // get movies that match multiple genres from the original movie
      if (recommendedMovies.length < 5 && movieGenreIds.length > 1) {
        logger.debug('Fetching movies from multiple genres', { genreIds: movieGenreIds });
        
        const multiGenreMovies = await tmdbService.getMoviesByMultipleGenres(movieGenreIds);
        
        const additionalMovies = multiGenreMovies
          .filter(movie => 
            movie.id.toString() !== movieId && 
            !recommendedMovies.some(rec => rec.id === movie.id)
          )
          .slice(0, 5 - recommendedMovies.length)
          .map(movie => ({
            id: movie.id,
            title: movie.title,
            overview: movie.overview,
            posterPath: movie.poster_path,
            score: movie.vote_average,
            releaseDate: movie.release_date,
            genreMatch: 'multiple',
            matchedGenres: tmdbService.getGenreNames(movie.genre_ids || [], allGenres)
          }));
          
        recommendedMovies = [...recommendedMovies, ...additionalMovies];
      }
      
      logger.info('Genre-based recommendations found', { 
        count: recommendedMovies.length,
        primaryGenre: allGenres.find(g => g.id === primaryGenreId)?.name
      });
      
    }
    
    // Strategy 3: Fallback to TMDB's own recommendations if we don't have enough
    if (recommendedMovies.length < 3) {
      logger.info('Getting TMDB recommendations as fallback', { 
        currentCount: recommendedMovies.length 
      });
      
      const tmdbRecommendations = await tmdbService.getMovieRecommendations(movieId);
      
      const fallbackMovies = tmdbRecommendations
        .filter(movie => 
          movie.id.toString() !== movieId && 
          !recommendedMovies.some(rec => rec.id === movie.id)
        )
        .slice(0, 5 - recommendedMovies.length)
        .map(movie => ({
          id: movie.id,
          title: movie.title,
          overview: movie.overview,
          posterPath: movie.poster_path,
          score: movie.vote_average,
          releaseDate: movie.release_date,
          genreMatch: 'tmdb-recommendation',
          matchedGenres: tmdbService.getGenreNames(movie.genre_ids || [], allGenres)
        }));
        
      recommendedMovies = [...recommendedMovies, ...fallbackMovies];
    }
    
    // Strategy 4: Final fallback to popular movies
    if (recommendedMovies.length < 3) {
      logger.warn('Using popular movies as final fallback', { 
        currentCount: recommendedMovies.length 
      });
      
      const popularMovies = await tmdbService.getPopularMovies();
      
      const popularFallback = popularMovies
        .filter(movie => 
          movie.id.toString() !== movieId && 
          !recommendedMovies.some(rec => rec.id === movie.id)
        )
        .slice(0, 5 - recommendedMovies.length)
        .map(movie => ({
          id: movie.id,
          title: movie.title,
          overview: movie.overview,
          posterPath: movie.poster_path,
          score: movie.vote_average,
          releaseDate: movie.release_date,
          genreMatch: 'popular-fallback',
          matchedGenres: tmdbService.getGenreNames(movie.genre_ids || [], allGenres)
        }));
        
      recommendedMovies = [...recommendedMovies, ...popularFallback];
    }
    
    // Limit to top 5 and sort by score
    recommendedMovies = recommendedMovies
      .sort((a, b) => (b.score || 0) - (a.score || 0))
      .slice(0, 5);

    logger.info('Final recommendations generated', { 
      movieId, 
      userId,
      reviewedMovie: reviewedMovie.title,
      reviewedMovieGenres: genreNames,
      recommendationCount: recommendedMovies.length,
      recommendationStrategies: recommendedMovies.map(r => r.genreMatch)
    });

    // Emit event with recommendations
    if (emit) {
      await emit({
        topic: 'recommendations-generated',
        data: {
          movieId,
          userId,
          reviewedMovie: reviewedMovie.title,
          reviewedMovieGenres: genreNames,
          recommendations: recommendedMovies,
          analysis: {
            score: analysis.score,
            isApproved: analysis.isApproved,
            reason: analysis.reason,
          },
          generatedAt: new Date().toISOString(),
        }
      });
    }

  } catch (error) {
    logger.error('Error generating recommendations', { 
      error,
      movieId,
      userId,
      reviewPreview: reviewText?.substring(0, 50) + (reviewText?.length > 50 ? '...' : ''),
    });
    
    // Emit error event
    if (emit) {
      await emit({
        topic: 'recommendations-generated',
        data: {
          movieId,
          userId,
          error: 'Failed to generate recommendations',
          generatedAt: new Date().toISOString(),
        }
      });
    }
  }
};
