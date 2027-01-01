export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "13.0.5"
  }
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      admin_audit_log: {
        Row: {
          action: string
          admin_id: string | null
          created_at: string
          details: Json | null
          id: string
          ip_address: unknown
          resource_id: string | null
          resource_type: string
          user_agent: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          admin_id?: string | null
          created_at?: string
          details?: Json | null
          id?: string
          ip_address?: unknown
          resource_id?: string | null
          resource_type: string
          user_agent?: string | null
        }
        Update: {
          action?: string
          admin_id?: string | null
          created_at?: string
          details?: Json | null
          id?: string
          ip_address?: unknown
          resource_id?: string | null
          resource_type?: string
          user_agent?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "admin_audit_log_admin_id_fkey"
            columns: ["admin_id"]
            isOneToOne: false
            referencedRelation: "admins"
            referencedColumns: ["id"]
          },
        ]
      }
      admin_invitations: {
        Row: {
          accepted_at: string | null
          created_at: string
          expires_at: string
          full_name: string
          id: string
          invited_by: string | null
          is_super_admin: boolean
          permissions: Json | null
          status: string
          target_email: string
          token: string
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string | null
          created_at?: string
          expires_at: string
          full_name: string
          id?: string
          invited_by?: string | null
          is_super_admin?: boolean
          permissions?: Json | null
          status?: string
          target_email: string
          token: string
        }
        Update: {
          accepted_at?: string | null
          created_at?: string
          expires_at?: string
          full_name?: string
          id?: string
          invited_by?: string | null
          is_super_admin?: boolean
          permissions?: Json | null
          status?: string
          target_email?: string
          token?: string
        }
        Relationships: [
          {
            foreignKeyName: "admin_invitations_invited_by_fkey"
            columns: ["invited_by"]
            isOneToOne: false
            referencedRelation: "admins"
            referencedColumns: ["id"]
          },
        ]
      }
      admins: {
        Row: {
          created_at: string
          created_by: string | null
          full_name: string
          id: string
          is_active: boolean
          is_super_admin: boolean
          permissions: Json | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          full_name: string
          id?: string
          is_active?: boolean
          is_super_admin?: boolean
          permissions?: Json | null
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          full_name?: string
          id?: string
          is_active?: boolean
          is_super_admin?: boolean
          permissions?: Json | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "admins_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "admins"
            referencedColumns: ["id"]
          },
        ]
      }
      arena_challenges: {
        Row: {
          challenge_name: string
          challenger_ep: number | null
          challenger_id: string
          challenger_score: number | null
          challenger_time_taken: number | null
          completed_at: string | null
          created_at: string
          id: string
          max_time_seconds: number
          opponent_ep: number | null
          opponent_id: string
          opponent_score: number | null
          opponent_time_taken: number | null
          question_ids: string[]
          status: string
          subject: string
          topic: string | null
          winner_id: string | null
        }
        ComputedFields: never
        Insert: {
          challenge_name?: string
          challenger_ep?: number | null
          challenger_id: string
          challenger_score?: number | null
          challenger_time_taken?: number | null
          completed_at?: string | null
          created_at?: string
          id?: string
          max_time_seconds?: number
          opponent_ep?: number | null
          opponent_id: string
          opponent_score?: number | null
          opponent_time_taken?: number | null
          question_ids?: string[]
          status?: string
          subject: string
          topic?: string | null
          winner_id?: string | null
        }
        Update: {
          challenge_name?: string
          challenger_ep?: number | null
          challenger_id?: string
          challenger_score?: number | null
          challenger_time_taken?: number | null
          completed_at?: string | null
          created_at?: string
          id?: string
          max_time_seconds?: number
          opponent_ep?: number | null
          opponent_id?: string
          opponent_score?: number | null
          opponent_time_taken?: number | null
          question_ids?: string[]
          status?: string
          subject?: string
          topic?: string | null
          winner_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "arena_challenges_challenger_id_fkey"
            columns: ["challenger_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "arena_challenges_opponent_id_fkey"
            columns: ["opponent_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "arena_challenges_winner_id_fkey"
            columns: ["winner_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      competitions: {
        Row: {
          class_year: string
          created_at: string
          created_by: string | null
          description: string | null
          end_date: string
          id: string
          start_date: string
          status: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          class_year?: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          end_date: string
          id?: string
          start_date: string
          status?: string
          title: string
          updated_at?: string
        }
        Update: {
          class_year?: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          end_date?: string
          id?: string
          start_date?: string
          status?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "competitions_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "admins"
            referencedColumns: ["id"]
          },
        ]
      }
      comprehension_passages_year6: {
        Row: {
          created_at: string | null
          id: string
          passage_text: string
          subject: string | null
          title: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          id?: string
          passage_text: string
          subject?: string | null
          title?: string | null
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          id?: string
          passage_text?: string
          subject?: string | null
          title?: string | null
          updated_at?: string | null
        }
        Relationships: []
      }
      comprehension_passages_year9: {
        Row: {
          created_at: string | null
          id: string
          passage_text: string
          subject: string | null
          title: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          id?: string
          passage_text: string
          subject?: string | null
          title?: string | null
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          id?: string
          passage_text?: string
          subject?: string | null
          title?: string | null
          updated_at?: string | null
        }
        Relationships: []
      }
      duplicate_question_ignore_pairs: {
        Row: {
          class_year: string
          created_at: string
          id: string
          ignored_by: string | null
          question_id_1: string
          question_id_2: string
        }
        ComputedFields: never
        Insert: {
          class_year: string
          created_at?: string
          id?: string
          ignored_by?: string | null
          question_id_1: string
          question_id_2: string
        }
        Update: {
          class_year?: string
          created_at?: string
          id?: string
          ignored_by?: string | null
          question_id_1?: string
          question_id_2?: string
        }
        Relationships: []
      }
      email_verification_codes: {
        Row: {
          code_hash: string | null
          created_at: string
          expires_at: string
          failed_attempts: number | null
          id: string
          user_id: string
          verified: boolean | null
        }
        ComputedFields: never
        Insert: {
          code_hash?: string | null
          created_at?: string
          expires_at: string
          failed_attempts?: number | null
          id?: string
          user_id: string
          verified?: boolean | null
        }
        Update: {
          code_hash?: string | null
          created_at?: string
          expires_at?: string
          failed_attempts?: number | null
          id?: string
          user_id?: string
          verified?: boolean | null
        }
        Relationships: []
      }
      flagged_questions: {
        Row: {
          class_year: string
          created_at: string | null
          details: string | null
          id: string
          question_id: string
          question_text: string
          reason: string
          resolved_at: string | null
          resolved_by: string | null
          status: string
          student_id: string
          subject: string
          topic: string | null
          uploaded_by: string | null
        }
        ComputedFields: never
        Insert: {
          class_year: string
          created_at?: string | null
          details?: string | null
          id?: string
          question_id: string
          question_text: string
          reason: string
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
          student_id: string
          subject: string
          topic?: string | null
          uploaded_by?: string | null
        }
        Update: {
          class_year?: string
          created_at?: string | null
          details?: string | null
          id?: string
          question_id?: string
          question_text?: string
          reason?: string
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
          student_id?: string
          subject?: string
          topic?: string | null
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "flagged_questions_resolved_by_fkey"
            columns: ["resolved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "flagged_questions_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      league_cohort_members: {
        Row: {
          cohort_id: string
          id: string
          joined_at: string
          student_id: string
          weekly_points: number
        }
        ComputedFields: never
        Insert: {
          cohort_id: string
          id?: string
          joined_at?: string
          student_id: string
          weekly_points?: number
        }
        Update: {
          cohort_id?: string
          id?: string
          joined_at?: string
          student_id?: string
          weekly_points?: number
        }
        Relationships: [
          {
            foreignKeyName: "league_cohort_members_cohort_id_fkey"
            columns: ["cohort_id"]
            isOneToOne: false
            referencedRelation: "league_cohorts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "league_cohort_members_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      league_cohorts: {
        Row: {
          cohort_number: number
          created_at: string
          id: string
          is_evaluated: boolean
          league_tier: number
          week_start_date: string
        }
        ComputedFields: never
        Insert: {
          cohort_number?: number
          created_at?: string
          id?: string
          is_evaluated?: boolean
          league_tier: number
          week_start_date: string
        }
        Update: {
          cohort_number?: number
          created_at?: string
          id?: string
          is_evaluated?: boolean
          league_tier?: number
          week_start_date?: string
        }
        Relationships: []
      }
      live_answers: {
        Row: {
          answered_at: string
          choice_index: number
          game_id: string
          id: string
          is_correct: boolean
          player_id: string
          points: number
          position: number
          question_id: string
        }
        ComputedFields: never
        Insert: {
          answered_at?: string
          choice_index: number
          game_id: string
          id?: string
          is_correct: boolean
          player_id: string
          points?: number
          position: number
          question_id: string
        }
        Update: {
          answered_at?: string
          choice_index?: number
          game_id?: string
          id?: string
          is_correct?: boolean
          player_id?: string
          points?: number
          position?: number
          question_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "live_answers_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "live_games"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "live_answers_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: false
            referencedRelation: "live_players"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "live_answers_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "live_questions"
            referencedColumns: ["id"]
          },
        ]
      }
      live_blocked_words: {
        Row: {
          added_by: string | null
          created_at: string
          word: string
        }
        ComputedFields: never
        Insert: {
          added_by?: string | null
          created_at?: string
          word: string
        }
        Update: {
          added_by?: string | null
          created_at?: string
          word?: string
        }
        Relationships: [
          {
            foreignKeyName: "live_blocked_words_added_by_fkey"
            columns: ["added_by"]
            isOneToOne: false
            referencedRelation: "admins"
            referencedColumns: ["id"]
          },
        ]
      }
      live_events: {
        Row: {
          caller_key: string
          created_at: string
          detail: NonNullable<Json>
          game_id: string | null
          id: number
          kind: string
        }
        ComputedFields: never
        Insert: {
          caller_key: string
          created_at?: string
          detail?: NonNullable<Json>
          game_id?: string | null
          id?: number
          kind: string
        }
        Update: {
          caller_key?: string
          created_at?: string
          detail?: NonNullable<Json>
          game_id?: string | null
          id?: number
          kind?: string
        }
        Relationships: [
          {
            foreignKeyName: "live_events_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "live_games"
            referencedColumns: ["id"]
          },
        ]
      }
      live_games: {
        Row: {
          answer_seconds: number
          class_year: string
          created_at: string
          created_by: string | null
          current_index: number
          ended_at: string | null
          guests_allowed: boolean
          host_code_hash: string | null
          id: string
          join_code: string | null
          lobby_locked: boolean
          question_count: number
          question_seconds: number
          question_started_at: string | null
          state: string
          subject: string | null
          title: string
          topics: string[]
          live_public_state: Json | null
        }
        ComputedFields: "live_public_state"
        Insert: {
          answer_seconds?: number
          class_year: string
          created_at?: string
          created_by?: string | null
          current_index?: number
          ended_at?: string | null
          guests_allowed?: boolean
          host_code_hash?: string | null
          id?: string
          join_code?: string | null
          lobby_locked?: boolean
          question_count: number
          question_seconds?: number
          question_started_at?: string | null
          state?: string
          subject?: string | null
          title: string
          topics?: string[]
        }
        Update: {
          answer_seconds?: number
          class_year?: string
          created_at?: string
          created_by?: string | null
          current_index?: number
          ended_at?: string | null
          guests_allowed?: boolean
          host_code_hash?: string | null
          id?: string
          join_code?: string | null
          lobby_locked?: boolean
          question_count?: number
          question_seconds?: number
          question_started_at?: string | null
          state?: string
          subject?: string | null
          title?: string
          topics?: string[]
        }
        Relationships: [
          {
            foreignKeyName: "live_games_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "admins"
            referencedColumns: ["id"]
          },
        ]
      }
      live_players: {
        Row: {
          created_at: string
          game_id: string
          guest_secret_hash: string | null
          id: string
          nickname: string | null
          removed: boolean
          score: number
          user_id: string | null
          live_display_name: string | null
        }
        ComputedFields: "live_display_name"
        Insert: {
          created_at?: string
          game_id: string
          guest_secret_hash?: string | null
          id?: string
          nickname?: string | null
          removed?: boolean
          score?: number
          user_id?: string | null
        }
        Update: {
          created_at?: string
          game_id?: string
          guest_secret_hash?: string | null
          id?: string
          nickname?: string | null
          removed?: boolean
          score?: number
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "live_players_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "live_games"
            referencedColumns: ["id"]
          },
        ]
      }
      live_questions: {
        Row: {
          content: NonNullable<Json>
          correct_index: number
          game_id: string
          id: string
          position: number
          question_id: string
          question_year: string
        }
        ComputedFields: never
        Insert: {
          content: NonNullable<Json>
          correct_index: number
          game_id: string
          id?: string
          position: number
          question_id: string
          question_year: string
        }
        Update: {
          content?: NonNullable<Json>
          correct_index?: number
          game_id?: string
          id?: string
          position?: number
          question_id?: string
          question_year?: string
        }
        Relationships: [
          {
            foreignKeyName: "live_questions_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "live_games"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          created_at: string
          id: string
          message: string
          metadata: Json | null
          read: boolean
          title: string
          type: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          message: string
          metadata?: Json | null
          read?: boolean
          title: string
          type: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          message?: string
          metadata?: Json | null
          read?: boolean
          title?: string
          type?: string
          user_id?: string
        }
        Relationships: []
      }
      parent_child_link_requests: {
        Row: {
          created_at: string
          id: string
          parent_id: string
          status: string
          student_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          parent_id: string
          status?: string
          student_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          parent_id?: string
          status?: string
          student_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "parent_child_link_requests_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "parents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "parent_child_link_requests_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      parent_weekly_digests: {
        Row: {
          created_at: string
          headline: string
          id: string
          is_read: boolean
          metrics: NonNullable<Json>
          narrative: string
          parent_id: string
          student_id: string
          week_end_date: string
          week_start_date: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          headline: string
          id?: string
          is_read?: boolean
          metrics?: NonNullable<Json>
          narrative: string
          parent_id: string
          student_id: string
          week_end_date: string
          week_start_date: string
        }
        Update: {
          created_at?: string
          headline?: string
          id?: string
          is_read?: boolean
          metrics?: NonNullable<Json>
          narrative?: string
          parent_id?: string
          student_id?: string
          week_end_date?: string
          week_start_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "parent_weekly_digests_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "parents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "parent_weekly_digests_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      parents: {
        Row: {
          created_at: string
          id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      password_reset_request_log: {
        Row: {
          created_at: string
          email_hash: string
          id: string
          request_ip: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email_hash: string
          id?: string
          request_ip?: string | null
        }
        Update: {
          created_at?: string
          email_hash?: string
          id?: string
          request_ip?: string | null
        }
        Relationships: []
      }
      practice_assignments: {
        Row: {
          completed_at: string | null
          created_at: string
          created_by_teacher_id: string | null
          duration: number
          id: string
          minutes_taken: number | null
          num_questions: number
          parent_id: string | null
          questions_snapshot: Json | null
          school_id: string | null
          score: number | null
          status: string
          student_id: string
          subject: string
          topics: string[]
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          created_at?: string
          created_by_teacher_id?: string | null
          duration: number
          id?: string
          minutes_taken?: number | null
          num_questions: number
          parent_id?: string | null
          questions_snapshot?: Json | null
          school_id?: string | null
          score?: number | null
          status?: string
          student_id: string
          subject: string
          topics: string[]
        }
        Update: {
          completed_at?: string | null
          created_at?: string
          created_by_teacher_id?: string | null
          duration?: number
          id?: string
          minutes_taken?: number | null
          num_questions?: number
          parent_id?: string | null
          questions_snapshot?: Json | null
          school_id?: string | null
          score?: number | null
          status?: string
          student_id?: string
          subject?: string
          topics?: string[]
        }
        Relationships: [
          {
            foreignKeyName: "practice_assignments_created_by_teacher_id_fkey"
            columns: ["created_by_teacher_id"]
            isOneToOne: false
            referencedRelation: "school_teachers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "practice_assignments_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "parents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "practice_assignments_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "practice_assignments_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          avatar_url: string | null
          created_at: string
          display_name: string | null
          email: string
          email_verified: boolean | null
          full_name: string | null
          id: string
          unique_id: string
          updated_at: string
          username: string | null
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string | null
          created_at?: string
          display_name?: string | null
          email: string
          email_verified?: boolean | null
          full_name?: string | null
          id: string
          unique_id?: string
          updated_at?: string
          username?: string | null
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          display_name?: string | null
          email?: string
          email_verified?: boolean | null
          full_name?: string | null
          id?: string
          unique_id?: string
          updated_at?: string
          username?: string | null
        }
        Relationships: []
      }
      quiz_options_year6: {
        Row: {
          created_at: string | null
          display_order: number | null
          id: string
          image_url: string | null
          is_correct: boolean | null
          option_text: string
          question_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          display_order?: number | null
          id?: string
          image_url?: string | null
          is_correct?: boolean | null
          option_text: string
          question_id: string
        }
        Update: {
          created_at?: string | null
          display_order?: number | null
          id?: string
          image_url?: string | null
          is_correct?: boolean | null
          option_text?: string
          question_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "quiz_options_year6_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "quiz_questions_year6"
            referencedColumns: ["id"]
          },
        ]
      }
      quiz_options_year9: {
        Row: {
          created_at: string | null
          display_order: number | null
          id: string
          image_url: string | null
          is_correct: boolean | null
          option_text: string
          question_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          display_order?: number | null
          id?: string
          image_url?: string | null
          is_correct?: boolean | null
          option_text: string
          question_id: string
        }
        Update: {
          created_at?: string | null
          display_order?: number | null
          id?: string
          image_url?: string | null
          is_correct?: boolean | null
          option_text?: string
          question_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "quiz_options_year9_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "quiz_questions_year9"
            referencedColumns: ["id"]
          },
        ]
      }
      quiz_questions_year6: {
        Row: {
          correct_answer: string
          created_at: string | null
          difficulty: string | null
          explanation: string | null
          id: string
          image_url: string | null
          passage_id: string | null
          question_text: string
          subject: string
          topic: string | null
          updated_at: string | null
          uploaded_by: string | null
        }
        ComputedFields: never
        Insert: {
          correct_answer: string
          created_at?: string | null
          difficulty?: string | null
          explanation?: string | null
          id?: string
          image_url?: string | null
          passage_id?: string | null
          question_text: string
          subject: string
          topic?: string | null
          updated_at?: string | null
          uploaded_by?: string | null
        }
        Update: {
          correct_answer?: string
          created_at?: string | null
          difficulty?: string | null
          explanation?: string | null
          id?: string
          image_url?: string | null
          passage_id?: string | null
          question_text?: string
          subject?: string
          topic?: string | null
          updated_at?: string | null
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "quiz_questions_year6_passage_id_fkey"
            columns: ["passage_id"]
            isOneToOne: false
            referencedRelation: "comprehension_passages_year6"
            referencedColumns: ["id"]
          },
        ]
      }
      quiz_questions_year9: {
        Row: {
          correct_answer: string
          created_at: string | null
          difficulty: string | null
          explanation: string | null
          id: string
          image_url: string | null
          passage_id: string | null
          question_text: string
          subject: string
          topic: string | null
          updated_at: string | null
          uploaded_by: string | null
        }
        ComputedFields: never
        Insert: {
          correct_answer: string
          created_at?: string | null
          difficulty?: string | null
          explanation?: string | null
          id?: string
          image_url?: string | null
          passage_id?: string | null
          question_text: string
          subject: string
          topic?: string | null
          updated_at?: string | null
          uploaded_by?: string | null
        }
        Update: {
          correct_answer?: string
          created_at?: string | null
          difficulty?: string | null
          explanation?: string | null
          id?: string
          image_url?: string | null
          passage_id?: string | null
          question_text?: string
          subject?: string
          topic?: string | null
          updated_at?: string | null
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "quiz_questions_year9_passage_id_fkey"
            columns: ["passage_id"]
            isOneToOne: false
            referencedRelation: "comprehension_passages_year9"
            referencedColumns: ["id"]
          },
        ]
      }
      quiz_results: {
        Row: {
          completed_at: string
          correct_answers: number
          created_at: string
          id: string
          score: number
          student_id: string
          subject: string
          total_questions: number
        }
        ComputedFields: never
        Insert: {
          completed_at?: string
          correct_answers: number
          created_at?: string
          id?: string
          score: number
          student_id: string
          subject: string
          total_questions: number
        }
        Update: {
          completed_at?: string
          correct_answers?: number
          created_at?: string
          id?: string
          score?: number
          student_id?: string
          subject?: string
          total_questions?: number
        }
        Relationships: [
          {
            foreignKeyName: "quiz_results_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      quiz_session_answers: {
        Row: {
          answered_at: string
          created_at: string
          graded: boolean
          id: string
          is_correct: boolean
          question_id: string
          selected_index: number | null
          session_id: string
          time_spent_ms: number
        }
        ComputedFields: never
        Insert: {
          answered_at?: string
          created_at?: string
          graded?: boolean
          id?: string
          is_correct?: boolean
          question_id: string
          selected_index?: number | null
          session_id: string
          time_spent_ms?: number
        }
        Update: {
          answered_at?: string
          created_at?: string
          graded?: boolean
          id?: string
          is_correct?: boolean
          question_id?: string
          selected_index?: number | null
          session_id?: string
          time_spent_ms?: number
        }
        Relationships: [
          {
            foreignKeyName: "quiz_session_answers_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "quiz_sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      quiz_sessions: {
        Row: {
          arena_challenge_id: string | null
          assignment_id: string | null
          completed_at: string | null
          id: string
          mode: string
          question_ids: string[]
          started_at: string
          status: string
          student_id: string
          subject: string | null
          topic: string | null
        }
        ComputedFields: never
        Insert: {
          arena_challenge_id?: string | null
          assignment_id?: string | null
          completed_at?: string | null
          id?: string
          mode?: string
          question_ids?: string[]
          started_at?: string
          status?: string
          student_id: string
          subject?: string | null
          topic?: string | null
        }
        Update: {
          arena_challenge_id?: string | null
          assignment_id?: string | null
          completed_at?: string | null
          id?: string
          mode?: string
          question_ids?: string[]
          started_at?: string
          status?: string
          student_id?: string
          subject?: string | null
          topic?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "quiz_sessions_arena_challenge_id_fkey"
            columns: ["arena_challenge_id"]
            isOneToOne: false
            referencedRelation: "arena_challenges"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quiz_sessions_assignment_id_fkey"
            columns: ["assignment_id"]
            isOneToOne: false
            referencedRelation: "practice_assignments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quiz_sessions_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      school_classes: {
        Row: {
          class_year: string | null
          created_at: string
          id: string
          lead_teacher: string | null
          level: string
          name: string
          school_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          class_year?: string | null
          created_at?: string
          id?: string
          lead_teacher?: string | null
          level: string
          name: string
          school_id: string
          updated_at?: string
        }
        Update: {
          class_year?: string | null
          created_at?: string
          id?: string
          lead_teacher?: string | null
          level?: string
          name?: string
          school_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "school_classes_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      school_exams: {
        Row: {
          class_id: string | null
          cohort: string
          created_at: string
          duration_minutes: number
          exam_date: string
          id: string
          instructions: string | null
          passing_score: number
          question_count: number
          school_id: string
          start_time: string | null
          status: string
          subject: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          class_id?: string | null
          cohort: string
          created_at?: string
          duration_minutes?: number
          exam_date: string
          id?: string
          instructions?: string | null
          passing_score?: number
          question_count?: number
          school_id: string
          start_time?: string | null
          status?: string
          subject: string
          title: string
          updated_at?: string
        }
        Update: {
          class_id?: string | null
          cohort?: string
          created_at?: string
          duration_minutes?: number
          exam_date?: string
          id?: string
          instructions?: string | null
          passing_score?: number
          question_count?: number
          school_id?: string
          start_time?: string | null
          status?: string
          subject?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "school_exams_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "school_classes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "school_exams_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      school_teachers: {
        Row: {
          assigned_class_ids: string[] | null
          created_at: string
          department: string | null
          email: string | null
          full_name: string
          id: string
          phone: string | null
          primary_subject: string | null
          school_id: string
          status: string
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          assigned_class_ids?: string[] | null
          created_at?: string
          department?: string | null
          email?: string | null
          full_name: string
          id?: string
          phone?: string | null
          primary_subject?: string | null
          school_id: string
          status?: string
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          assigned_class_ids?: string[] | null
          created_at?: string
          department?: string | null
          email?: string | null
          full_name?: string
          id?: string
          phone?: string | null
          primary_subject?: string | null
          school_id?: string
          status?: string
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "school_teachers_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      schools: {
        Row: {
          address: string | null
          contact_email: string | null
          created_at: string
          id: string
          school_code: string
          school_name: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          contact_email?: string | null
          created_at?: string
          id?: string
          school_code?: string
          school_name?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          address?: string | null
          contact_email?: string | null
          created_at?: string
          id?: string
          school_code?: string
          school_name?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      student_badges: {
        Row: {
          badge_id: string
          id: string
          metadata: Json | null
          student_id: string
          tier: number
          unlocked_at: string
        }
        ComputedFields: never
        Insert: {
          badge_id: string
          id?: string
          metadata?: Json | null
          student_id: string
          tier?: number
          unlocked_at?: string
        }
        Update: {
          badge_id?: string
          id?: string
          metadata?: Json | null
          student_id?: string
          tier?: number
          unlocked_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "student_badges_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      student_certificates: {
        Row: {
          certificate_type: string
          description: string
          id: string
          issued_at: string
          metadata: Json | null
          student_id: string
          title: string
          verification_code: string
        }
        ComputedFields: never
        Insert: {
          certificate_type: string
          description: string
          id?: string
          issued_at?: string
          metadata?: Json | null
          student_id: string
          title: string
          verification_code: string
        }
        Update: {
          certificate_type?: string
          description?: string
          id?: string
          issued_at?: string
          metadata?: Json | null
          student_id?: string
          title?: string
          verification_code?: string
        }
        Relationships: [
          {
            foreignKeyName: "student_certificates_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      student_gamification_profile: {
        Row: {
          current_league_tier: number
          current_level: number
          duel_win_streak: number
          last_daily_challenge_date: string | null
          last_qualifying_date: string | null
          lifetime_ep: number
          longest_streak: number
          monthly_ep: number
          pinned_badge_ids: string[]
          streak_count: number
          streak_shields: number
          student_id: string
          updated_at: string
          weekly_ep: number
        }
        ComputedFields: never
        Insert: {
          current_league_tier?: number
          current_level?: number
          duel_win_streak?: number
          last_daily_challenge_date?: string | null
          last_qualifying_date?: string | null
          lifetime_ep?: number
          longest_streak?: number
          monthly_ep?: number
          pinned_badge_ids?: string[]
          streak_count?: number
          streak_shields?: number
          student_id: string
          updated_at?: string
          weekly_ep?: number
        }
        Update: {
          current_league_tier?: number
          current_level?: number
          duel_win_streak?: number
          last_daily_challenge_date?: string | null
          last_qualifying_date?: string | null
          lifetime_ep?: number
          longest_streak?: number
          monthly_ep?: number
          pinned_badge_ids?: string[]
          streak_count?: number
          streak_shields?: number
          student_id?: string
          updated_at?: string
          weekly_ep?: number
        }
        Relationships: [
          {
            foreignKeyName: "student_gamification_profile_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: true
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      student_points_ledger: {
        Row: {
          amount: number
          created_at: string
          id: string
          metadata: Json | null
          reference_id: string | null
          source_type: string
          student_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          id?: string
          metadata?: Json | null
          reference_id?: string | null
          source_type: string
          student_id: string
        }
        Update: {
          amount?: number
          created_at?: string
          id?: string
          metadata?: Json | null
          reference_id?: string | null
          source_type?: string
          student_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "student_points_ledger_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      student_streaks: {
        Row: {
          created_at: string
          current_streak: number
          id: string
          last_activity_date: string | null
          longest_streak: number
          student_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          current_streak?: number
          id?: string
          last_activity_date?: string | null
          longest_streak?: number
          student_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          current_streak?: number
          id?: string
          last_activity_date?: string | null
          longest_streak?: number
          student_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "student_streaks_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: true
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      student_topic_mastery: {
        Row: {
          id: string
          last_assessed_at: string
          rolling_accuracy: number
          rolling_answers: boolean[]
          status: string
          student_id: string
          subject: string
          topic: string
          total_attempted: number
        }
        ComputedFields: never
        Insert: {
          id?: string
          last_assessed_at?: string
          rolling_accuracy?: number
          rolling_answers?: boolean[]
          status?: string
          student_id: string
          subject: string
          topic: string
          total_attempted?: number
        }
        Update: {
          id?: string
          last_assessed_at?: string
          rolling_accuracy?: number
          rolling_answers?: boolean[]
          status?: string
          student_id?: string
          subject?: string
          topic?: string
          total_attempted?: number
        }
        Relationships: [
          {
            foreignKeyName: "student_topic_mastery_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      students: {
        Row: {
          class_id: string | null
          class_year: Database["public"]["Enums"]["class_year"] | null
          created_at: string
          date_of_birth: string | null
          id: string
          is_premium: boolean | null
          onboarding_completed: boolean | null
          parent_id: string | null
          school_id: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          class_id?: string | null
          class_year?: Database["public"]["Enums"]["class_year"] | null
          created_at?: string
          date_of_birth?: string | null
          id?: string
          is_premium?: boolean | null
          onboarding_completed?: boolean | null
          parent_id?: string | null
          school_id?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          class_id?: string | null
          class_year?: Database["public"]["Enums"]["class_year"] | null
          created_at?: string
          date_of_birth?: string | null
          id?: string
          is_premium?: boolean | null
          onboarding_completed?: boolean | null
          parent_id?: string | null
          school_id?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "students_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "school_classes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "students_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "parents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "students_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "students_user_id_profiles_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      subjects: {
        Row: {
          available_year_6: boolean
          available_year_9: boolean
          category: string
          code: string
          created_at: string
          created_by: string | null
          description: string | null
          display_order: number
          icon: string | null
          id: string
          is_active: boolean
          name: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          available_year_6?: boolean
          available_year_9?: boolean
          category?: string
          code: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          display_order?: number
          icon?: string | null
          id?: string
          is_active?: boolean
          name: string
          updated_at?: string
        }
        Update: {
          available_year_6?: boolean
          available_year_9?: boolean
          category?: string
          code?: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          display_order?: number
          icon?: string | null
          id?: string
          is_active?: boolean
          name?: string
          updated_at?: string
        }
        Relationships: []
      }
      subscriptions: {
        Row: {
          amount: number
          created_at: string
          currency: string
          expires_at: string | null
          id: string
          metadata: NonNullable<Json>
          parent_id: string
          plan: string
          started_at: string
          status: string
          student_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount?: number
          created_at?: string
          currency?: string
          expires_at?: string | null
          id?: string
          metadata?: NonNullable<Json>
          parent_id: string
          plan?: string
          started_at?: string
          status?: string
          student_id: string
          updated_at?: string
        }
        Update: {
          amount?: number
          created_at?: string
          currency?: string
          expires_at?: string | null
          id?: string
          metadata?: NonNullable<Json>
          parent_id?: string
          plan?: string
          started_at?: string
          status?: string
          student_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "subscriptions_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "parents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subscriptions_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      support_message_log: {
        Row: {
          created_at: string
          id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          user_id?: string
        }
        Relationships: []
      }
      system_settings: {
        Row: {
          description: string | null
          key: string
          updated_at: string
          updated_by: string | null
          value: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          description?: string | null
          key: string
          updated_at?: string
          updated_by?: string | null
          value: NonNullable<Json>
        }
        Update: {
          description?: string | null
          key?: string
          updated_at?: string
          updated_by?: string | null
          value?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "system_settings_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "admins"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      verification_request_log: {
        Row: {
          created_at: string
          id: string
          request_ip: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          request_ip?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          request_ip?: string | null
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      topic_question_counts_year6: {
        Row: {
          questions_count: number | null
          subject: string | null
          topic: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      topic_question_counts_year9: {
        Row: {
          questions_count: number | null
          subject: string | null
          topic: string | null
        }
        ComputedFields: never
        Relationships: []
      }
    }
    Functions: {
      abandon_quiz_session: {
        Args: { p_session_id: string }
        Returns: undefined
      }
      assign_student_to_weekly_cohort: {
        Args: { p_student_id: string }
        Returns: string
      }
      auto_merge_all_exact_duplicates: {
        Args: { p_class_year: string }
        Returns: Json
      }
      check_teacher_email_availability: {
        Args: { check_email: string; exclude_teacher_id?: string }
        Returns: Json
      }
      count_duplicate_question_clusters: {
        Args: { p_class_year: string }
        Returns: number
      }
      create_arena_challenge: {
        Args: {
          p_challenge_name: string
          p_challenger_id: string
          p_max_time_seconds?: number
          p_opponent_id: string
          p_question_count?: number
          p_question_ids?: string[]
          p_subject: string
          p_topic?: string
        }
        Returns: string
      }
      delete_subject_safe: {
        Args: { p_force_archive_if_populated?: boolean; p_subject_id: string }
        Returns: Json
      }
      expire_stale_arena_challenges: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      finalize_quiz_session: {
        Args: { p_awards: Json; p_session_id: string }
        Returns: Json
      }
      find_duplicate_question_clusters: {
        Args: {
          p_class_year: string
          p_match_type?: string
          p_subject?: string
          p_threshold?: number
        }
        Returns: Json
      }
      generate_invitation_token: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      generate_unique_id: { Args: Record<PropertyKey, never>; Returns: string }
      get_admin_display_names: {
        Args: { p_user_ids: string[] }
        Returns: {
          full_name: string
          user_id: string
        }[]
      }
      get_admin_flag_people: {
        Args: { p_flag_ids: string[] }
        Returns: {
          flag_id: string
          resolver_name: string
          student_email: string
          student_name: string
        }[]
      }
      get_admin_id: { Args: { _user_id: string }; Returns: string }
      get_admin_people_counts: {
        Args: Record<PropertyKey, never>
        Returns: {
          parent_count: number
          school_count: number
          student_count: number
        }[]
      }
      get_admin_quiz_results_export: {
        Args: Record<PropertyKey, never>
        Returns: {
          class_year: Database["public"]["Enums"]["class_year"]
          completed_at: string
          correct_answers: number
          id: string
          score: number
          student_name: string
          subject: string
          total_questions: number
        }[]
      }
      get_admin_students_export: {
        Args: Record<PropertyKey, never>
        Returns: {
          class_year: Database["public"]["Enums"]["class_year"]
          created_at: string
          email: string
          full_name: string
          onboarding_completed: boolean
          student_id: string
        }[]
      }
      get_admin_subjects_with_counts: {
        Args: Record<PropertyKey, never>
        Returns: {
          available_year_6: boolean
          available_year_9: boolean
          category: string
          code: string
          created_at: string
          description: string
          display_order: number
          icon: string
          id: string
          is_active: boolean
          name: string
          total_count: number
          updated_at: string
          year_6_count: number
          year_9_count: number
        }[]
      }
      get_invitation_details: { Args: { _token: string }; Returns: Json }
      get_platform_student_rank: {
        Args: Record<PropertyKey, never>
        Returns: {
          points_rank: number
          points_total: number
          score_rank: number
          score_total: number
        }[]
      }
      get_practice_bank: {
        Args: {
          p_class_year: string
          p_limit?: number
          p_question_ids?: string[]
          p_subject?: string
          p_topics?: string[]
        }
        Returns: Json
      }
      get_public_leaderboard: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      get_required_ep_for_level: { Args: { p_level: number }; Returns: number }
      get_school_names: {
        Args: { p_school_id?: string }
        Returns: {
          id: string
          school_name: string
        }[]
      }
      get_student_duel_challenges: {
        Args: { p_limit?: number }
        Returns: {
          challenge_name: string
          challenger_ep: number
          challenger_id: string
          challenger_name: string
          challenger_school: string
          challenger_score: number
          challenger_time_taken: number
          challenger_username: string
          completed_at: string
          created_at: string
          id: string
          max_time_seconds: number
          opponent_ep: number
          opponent_id: string
          opponent_name: string
          opponent_school: string
          opponent_score: number
          opponent_time_taken: number
          opponent_username: string
          question_ids: string[]
          status: string
          subject: string
          topic: string
          winner_id: string
        }[]
      }
      get_student_league_cohort: {
        Args: { p_student_id: string }
        Returns: Json
      }
      has_permission: { Args: { _permission: string }; Returns: boolean }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      ignore_duplicate_cluster: {
        Args: { p_class_year: string; p_question_ids: string[] }
        Returns: Json
      }
      is_admin: { Args: { _user_id: string }; Returns: boolean }
      is_super_admin: { Args: { _user_id: string }; Returns: boolean }
      issue_certificate: {
        Args: {
          p_certificate_type: string
          p_description: string
          p_metadata?: Json
          p_student_id: string
          p_title: string
        }
        Returns: string
      }
      link_student_to_school: {
        Args: { p_student_code: string }
        Returns: {
          class_year: string
          full_name: string
          parent_id: string
          student_id: string
          unique_id: string
        }[]
      }
      live_caller_key: { Args: Record<PropertyKey, never>; Returns: string }
      live_caller_player: {
        Args: { p_game_id: string; p_guest_secret: string; p_player_id: string }
        Returns: {
          created_at: string
          game_id: string
          guest_secret_hash: string | null
          id: string
          nickname: string | null
          removed: boolean
          score: number
          user_id: string | null
        }
        SetofOptions: {
          from: "*"
          to: "live_players"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      live_channel_is_open: { Args: { p_topic: string }; Returns: boolean }
      live_clean_nickname: { Args: { p_nickname: string }; Returns: string }
      live_create_game: {
        Args: {
          p_answer_seconds?: number
          p_class_year: string
          p_guests_allowed?: boolean
          p_host_code: string
          p_question_count: number
          p_question_seconds?: number
          p_subject?: string
          p_title: string
          p_topics?: string[]
        }
        Returns: Json
      }
      live_display_name: {
        Args: {
          p_player: Omit<
            Database["public"]["Tables"]["live_players"]["Row"],
            Database["public"]["Tables"]["live_players"]["ComputedFields"]
          >
        }
        Returns: string
      }
      live_game_public_state: {
        Args: {
          p_game_id: string
          p_guest_secret?: string
          p_player_id?: string
        }
        Returns: Json
      }
      live_host_check: {
        Args: { p_game_id: string; p_host_code: string }
        Returns: Json
      }
      live_host_state: {
        Args: { p_game_id: string; p_host_code: string }
        Returns: Json
      }
      live_host_step: {
        Args: { p_action: string; p_admin?: string; p_game_id: string }
        Returns: Json
      }
      live_join_game: {
        Args: {
          p_guest_secret?: string
          p_join_code: string
          p_nickname?: string
        }
        Returns: Json
      }
      live_lookup_by_code: { Args: { p_join_code: string }; Returns: Json }
      live_nickname_problem: {
        Args: { p_game_id: string; p_nickname: string }
        Returns: string
      }
      live_note_wrong_code: {
        Args: { p_game_id: string; p_key: string; p_kind: string }
        Returns: undefined
      }
      live_open_question: {
        Args: {
          p_game_id: string
          p_guest_secret?: string
          p_player_id?: string
        }
        Returns: Json
      }
      live_pick_questions: { Args: { p_game_id: string }; Returns: number }
      live_public_state: {
        Args: {
          p_game: Omit<
            Database["public"]["Tables"]["live_games"]["Row"],
            Database["public"]["Tables"]["live_games"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      live_remove_player: {
        Args: { p_game_id: string; p_player_id: string }
        Returns: Json
      }
      live_report: { Args: { p_game_id: string }; Returns: Json }
      live_reset_host_code: {
        Args: { p_game_id: string; p_new_code: string }
        Returns: Json
      }
      live_scores: {
        Args: {
          p_game_id: string
          p_guest_secret?: string
          p_player_id?: string
        }
        Returns: Json
      }
      live_standings: {
        Args: { p_game_id: string; p_limit: number }
        Returns: Json
      }
      live_submit_answer: {
        Args: {
          p_choice_index: number
          p_game_id: string
          p_guest_secret?: string
          p_player_id?: string
        }
        Returns: Json
      }
      log_admin_action: {
        Args: {
          _action: string
          _admin_id: string
          _details: Json
          _resource_id: string
          _resource_type: string
        }
        Returns: undefined
      }
      log_admin_action_impl: {
        Args: {
          _action?: string
          _admin_id?: string
          _details?: Json
          _resource_id?: string
          _resource_type?: string
        }
        Returns: string
      }
      lookup_parent_by_code: {
        Args: { p_code: string }
        Returns: {
          full_name: string
          parent_id: string
        }[]
      }
      lookup_student_by_code: {
        Args: { p_query: string }
        Returns: {
          class_year: string
          full_name: string
          parent_id: string
          student_id: string
          unique_id: string
          user_id: string
          username: string
        }[]
      }
      may_send_linked_notification: {
        Args: { p_metadata: Json; p_type: string; p_user_id: string }
        Returns: boolean
      }
      reconcile_student_points_ledger: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      rematch_arena_challenge: {
        Args: { p_challenge_id: string }
        Returns: string
      }
      remove_admin: { Args: { p_admin_id: string }; Returns: undefined }
      rename_subject_cascade: {
        Args: { p_new_name: string; p_subject_id: string }
        Returns: Json
      }
      reset_weekly_league_cohorts: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      resolve_duplicate_questions: {
        Args: {
          p_action?: string
          p_canonical_id: string
          p_class_year: string
          p_duplicate_ids: string[]
        }
        Returns: Json
      }
      respond_arena_challenge: {
        Args: { p_accept: boolean; p_challenge_id: string }
        Returns: Json
      }
      respond_to_link_request: {
        Args: { p_accept: boolean; p_request_id: string }
        Returns: undefined
      }
      save_assignment_snapshot: {
        Args: { p_assignment_id: string; p_snapshot: Json }
        Returns: undefined
      }
      search_duel_opponents: {
        Args: { p_limit?: number; p_query?: string }
        Returns: {
          class_year: string
          full_name: string
          id: string
          school_name: string
          username: string
        }[]
      }
      start_instant_duel: {
        Args: {
          p_max_time_seconds?: number
          p_question_count?: number
          p_subject: string
          p_topic?: string
        }
        Returns: Json
      }
      start_quiz_session: {
        Args: {
          p_arena_challenge_id?: string
          p_assignment_id?: string
          p_mode: string
          p_question_ids: string[]
          p_subject?: string
          p_topic?: string
        }
        Returns: Json
      }
      submit_duel_turn: {
        Args: { p_challenge_id: string; p_session_id: string }
        Returns: Json
      }
      submit_quiz_answer: {
        Args: {
          p_question_id: string
          p_selected_index: number
          p_session_id: string
          p_time_spent_ms?: number
        }
        Returns: Json
      }
      update_pinned_badges: {
        Args: { p_badge_ids: string[] }
        Returns: undefined
      }
      update_student_cohort_points: {
        Args: { p_additional_ep: number; p_student_id: string }
        Returns: undefined
      }
      update_student_streak: {
        Args: { p_student_id: string }
        Returns: undefined
      }
      update_student_streak_impl: {
        Args: { p_student_id: string }
        Returns: undefined
      }
      verify_certificate: { Args: { p_code: string }; Returns: Json }
    }
    Enums: {
      app_role: "student" | "parent" | "school" | "admin" | "teacher"
      class_year: "year_6" | "year_9"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {
      app_role: ["student", "parent", "school", "admin", "teacher"],
      class_year: ["year_6", "year_9"],
    },
  },
} as const
