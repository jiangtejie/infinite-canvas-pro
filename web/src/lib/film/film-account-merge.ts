import type { FilmAsset } from "@/lib/film/types";

export type FilmLibrarySnapshot = {
    characters: FilmAsset[];
    locations: FilmAsset[];
    props: FilmAsset[];
    costumes: FilmAsset[];
    styles: FilmAsset[];
};

