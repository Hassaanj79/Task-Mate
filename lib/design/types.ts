export type DesignKind = "page" | "screen" | "component" | "marketing" | "other";
export type DesignStatus = "draft" | "approved" | "old";

export const KINDS: Record<DesignKind, string> = {
  page: "Web page",
  screen: "App screen",
  component: "Component",
  marketing: "Marketing",
  other: "Other",
};
export const KIND_IDS = Object.keys(KINDS) as [DesignKind, ...DesignKind[]];

export type BrandColor = { name: string; value: string; use: string };
export type BrandFont = { name: string; use: string };
export type BrandLogo = { name: string; path: string; use: string };
export type Brand = {
  org_id: string;
  about: string;
  voice: string;
  layout: string;
  rules: string;
  colors: BrandColor[];
  fonts: BrandFont[];
  logos: BrandLogo[];
  updated_by: string | null;
  updated_at: string;
};
export type BrandChanges = Partial<Omit<Brand, "org_id" | "updated_by" | "updated_at">>;

export type Design = {
  id: string;
  org_id: string;
  title: string;
  kind: DesignKind;
  notes: string;
  figma_url: string | null;
  image_path: string | null;
  status: DesignStatus;
  /** The latest version; 0 when it has no page of its own. */
  version: number;
  approved_version: number | null;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
};
export type DesignVersion = {
  design_id: string;
  number: number;
  html: string;
  note: string;
  via: string;
  created_by: string | null;
  created_at: string;
};
export type DesignChanges = Partial<Pick<Design, "title" | "kind" | "notes" | "figma_url" | "image_path">>;

/** A hex color, or one of CSS's functions for them. Nothing else gets into a style. */
export const COLOR = /^(#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})|(rgb|hsl|oklch|oklab|lab|lch)a?\([0-9a-z.,%/ +-]+\))$/i;
export const FIGMA = /^https:\/\/([a-z0-9-]+\.)?figma\.com\//;
/** The database takes 2 MB; what is sent has to fit in one request too. */
export const MAX_HTML = 2 * 1024 * 1024;

type ReadOnly<T> = { Row: T; Insert: Record<string, never>; Update: Record<string, never> };
export type DesignTables = {
  brands: ReadOnly<Brand>;
  designs: ReadOnly<Design>;
  design_versions: ReadOnly<DesignVersion>;
};
export type DesignFunctions = {
  save_brand: { Args: { p_org: string; p_changes: BrandChanges }; Returns: undefined };
  create_design: {
    Args: {
      p_org: string;
      p_title: string;
      p_kind?: DesignKind;
      p_notes?: string;
      p_html?: string | null;
      p_note?: string;
      p_figma?: string | null;
      p_image?: string | null;
    };
    Returns: string;
  };
  add_design_version: { Args: { p_design: string; p_html: string; p_note?: string }; Returns: number };
  update_design: { Args: { p_design: string; p_changes: DesignChanges }; Returns: undefined };
  set_design_status: { Args: { p_design: string; p_status: DesignStatus; p_version?: number | null }; Returns: undefined };
  delete_design: { Args: { p_design: string }; Returns: undefined };
};
