import { createClient } from '@supabase/supabase-js';

const DEFAULT_SUPABASE_URL = 'https://hgytzvhrnbkpfvgodwyn.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImhneXR6dmhybmJrcGZ2Z29kd3luIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTA2OTUwMTcsImV4cCI6MjEwNjI3MTAxN30.yjFzhh6pKAP5hOU_CMW2EGlaRkP8xYY3zqCHdI-Kjdo';

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL || DEFAULT_SUPABASE_URL).trim();
const supabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY || DEFAULT_SUPABASE_ANON_KEY).trim();

export const SUPABASE_URL = supabaseUrl;
export const supabase = createClient(supabaseUrl, supabaseAnonKey);
