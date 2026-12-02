import { FeaturedPhotoGallery } from "@/components/sections/featured-photo-gallery";
import type { PhotoGalleryTexts } from "@/lib/site-text-keys";
import type { CmsSection, GalleryCollectionDto } from "@/types/cms";

export function GalleryCollectionsSection({
  section,
  collections,
  texts,
}: {
  section: CmsSection;
  collections: GalleryCollectionDto[];
  texts: PhotoGalleryTexts;
}) {
  return <FeaturedPhotoGallery section={section} collections={collections} texts={texts} />;
}
