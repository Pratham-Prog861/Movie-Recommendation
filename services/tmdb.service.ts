import axios from 'axios';
import { z } from 'zod';

// Schema for TMDB genre data
const tmdbGenreSchema = z.object({
  id: z.number(),
  name: z.string(),
});

// Schema for TMDB movie data
const tmdbMovieSchema = z.object({
  id: z.number(),
  title: z.string(),
  overview: z.string().optional(),
  poster_path: z.string().nullable(),
  backdrop_path: z.string().nullable(),
  release_date: z.string().optional(),
  vote_average: z.number().optional(),
  vote_count: z.number().optional(),
  genre_ids: z.array(z.number()).optional(),
  genres: z.array(tmdbGenreSchema).optional(), // For detailed movie responses
  original_language: z.string().optional(),
});

type TMDBGenre = z.infer<typeof tmdbGenreSchema>;
type TMDBMovie = z.infer<typeof tmdbMovieSchema>;

export class TMDbService {
  private readonly baseUrl = 'https://api.themoviedb.org/3';
  private readonly apiKey: string;
  private readonly axiosInstance;

  constructor(apiKey: string) {
    if (!apiKey) {
      throw new Error('TMDB API key is required');
    }
    this.apiKey = apiKey;
    this.axiosInstance = axios.create({
      baseURL: this.baseUrl,
      params: {
        api_key: this.apiKey,
        language: 'en-US',
      },
    });
  }

  async getMovieDetails(movieId: string | number): Promise<TMDBMovie> {
    try {
      const response = await this.axiosInstance.get(`/movie/${movieId}`);
      return tmdbMovieSchema.parse(response.data);
    } catch (error) {
      console.error('Error fetching movie details:', error);
      throw new Error('Failed to fetch movie details');
    }
  }

  async getMovieRecommendations(movieId: string | number): Promise<TMDBMovie[]> {
    try {
      const response = await this.axiosInstance.get(
        `/movie/${movieId}/recommendations`
      );
      return z.array(tmdbMovieSchema).parse(response.data.results || []);
    } catch (error) {
      console.error('Error fetching movie recommendations:', error);
      return [];
    }
  }

  async searchMovies(query: string): Promise<TMDBMovie[]> {
    try {
      const response = await this.axiosInstance.get('/search/movie', {
        params: { query },
      });
      return z.array(tmdbMovieSchema).parse(response.data.results || []);
    } catch (error) {
      console.error('Error searching movies:', error);
      return [];
    }
  }

  async getPopularMovies(): Promise<TMDBMovie[]> {
    try {
      const response = await this.axiosInstance.get('/movie/popular');
      return z.array(tmdbMovieSchema).parse(response.data.results || []);
    } catch (error) {
      console.error('Error fetching popular movies:', error);
      return [];
    }
  }

  async getGenres(): Promise<TMDBGenre[]> {
    try {
      const response = await this.axiosInstance.get('/genre/movie/list');
      return z.array(tmdbGenreSchema).parse(response.data.genres || []);
    } catch (error) {
      console.error('Error fetching genres:', error);
      return [];
    }
  }

  async getMoviesByGenre(genreId: number, page: number = 1): Promise<TMDBMovie[]> {
    try {
      const response = await this.axiosInstance.get('/discover/movie', {
        params: {
          with_genres: genreId,
          page,
          sort_by: 'vote_average.desc',
          'vote_count.gte': 100, // Only movies with at least 100 votes for better quality
        },
      });
      return z.array(tmdbMovieSchema).parse(response.data.results || []);
    } catch (error) {
      console.error('Error fetching movies by genre:', error);
      return [];
    }
  }

  async getMoviesByMultipleGenres(genreIds: number[], page: number = 1): Promise<TMDBMovie[]> {
    try {
      const response = await this.axiosInstance.get('/discover/movie', {
        params: {
          with_genres: genreIds.join(','),
          page,
          sort_by: 'vote_average.desc',
          'vote_count.gte': 50, // Slightly lower threshold for multi-genre search
        },
      });
      return z.array(tmdbMovieSchema).parse(response.data.results || []);
    } catch (error) {
      console.error('Error fetching movies by multiple genres:', error);
      return [];
    }
  }

  getGenreNames(genreIds: number[], allGenres: TMDBGenre[]): string[] {
    return genreIds
      .map(id => allGenres.find(genre => genre.id === id)?.name)
      .filter((name): name is string => Boolean(name));
  }
}

// Create a singleton instance
export const tmdbService = new TMDbService(process.env.TMDB_API_KEY || '');
