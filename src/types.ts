export type ThemeMode = 'LIGHT' | 'DARK' | 'SYSTEM';

export interface ExampurCourse {
  id: string;
  title: string;
  desc_header_image?: string;
  cover_image?: string;
  thumbnail?: string;
  image_icon?: string;
  validity?: string;
  end_date?: string;
  start_date?: string;
  mrp?: string;
  course_sp?: string;
  description?: string;
  combo_course_ids?: string;
  extra_json?: {
    is_new?: string;
    is_trending?: string;
    is_live?: string;
  };
  donorCount?: number;
  donatedAt?: number;
}

export interface ExampurTile {
  id?: string | number;
  tile_name?: string;
  type?: string;
  revert_api?: string;
  meta?: {
    list?: ExampurSubject[];
    description?: {
      heading?: string;
      data?: string;
    };
  };
}

export interface ExampurSubject {
  id?: string | number;
  topic_id?: string | number;
  segment_fk?: string | number;
  type?: string;
  revert_api?: string;
  title?: string;
  name?: string;
  subject_name?: string;
  topic_name?: string;
  image?: string;
  image_icon?: string;
  icon?: string;
  thumbnail?: string;
  total_videos?: string | number;
  total_pdfs?: string | number;
  count?: string | number;
  list?: ExampurSubject[];
}

export interface ExampurContentItem {
  id?: string | number;
  title?: string;
  file_url?: string;
  join_url?: string;
  pdf_url?: string;
  pdf_view_url?: string;
  vdc_id?: string;
  bitrate_urls?: Array<{title?: string; url?: string}>;
  file_type?: string | number;
  video_type?: string | number;
  had_pdf?: string | number;
  is_locked?: string | number;
  is_drm?: string | number;
  thumbnail_url?: string;
  video_duration?: string | number;
  video_length?: string | number;
  start_date?: string | number;
  created?: string | number;
  payload?: {
    topic_id?: string;
    tile_id?: string;
    tile_type?: string;
    revert_api?: string;
    course_id?: string;
  };
}

export interface HistoryEntry {
  id: string;
  title: string;
  url: string;
  courseId?: string;
  courseTitle?: string;
  watchedAt: number;
  thumbnail?: string;
}

export interface ExampurUser {
  id: string;
  name: string;
  email?: string;
  mobile?: string;
  profile_picture?: string;
  city?: string;
  state?: string;
  donating?: boolean;
  donatedCount?: number;
}
