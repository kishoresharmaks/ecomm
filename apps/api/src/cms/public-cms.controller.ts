import { Controller, Get, Header, Inject, Param, Query } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { Public } from "../auth/decorators/public.decorator";
import { CmsService } from "./cms.service";
import { SeoEntryQueryDto } from "./dto/seo-entry.dto";

@ApiTags("Public CMS")
@Public()
@Controller("cms")
export class PublicCmsController {
  constructor(@Inject(CmsService) private readonly cmsService: CmsService) {}

  @Get("banners")
  @Header("Cache-Control", "public, max-age=60, stale-while-revalidate=300")
  @ApiOperation({ summary: "List published storefront banners." })
  listBanners() {
    return this.cmsService.listPublishedBanners();
  }

  @Get("announcements")
  @Header("Cache-Control", "public, max-age=30, stale-while-revalidate=120")
  @ApiOperation({ summary: "List published announcements." })
  listAnnouncements(@Query("targetAudience") targetAudience?: string) {
    return this.cmsService.listPublishedAnnouncements(targetAudience);
  }

  @Get("popup-announcements")
  @Header("Cache-Control", "public, max-age=30, stale-while-revalidate=120")
  @ApiOperation({ summary: "List active customer homepage promotional popups." })
  listPopupAnnouncements() {
    return this.cmsService.listPublishedPopupAnnouncements();
  }

  @Get("homepage-sections")
  @Header("Cache-Control", "public, max-age=60, stale-while-revalidate=300")
  @ApiOperation({ summary: "List published homepage sections." })
  listHomepageSections() {
    return this.cmsService.listPublishedHomepageSections();
  }

  @Get("pages")
  @Header("Cache-Control", "public, max-age=60, stale-while-revalidate=300")
  @ApiOperation({ summary: "List published CMS or policy pages." })
  listPages(): Promise<unknown> {
    return this.cmsService.listPublishedPages();
  }

  @Get("seo/resolve")
  @Header("Cache-Control", "public, max-age=60, stale-while-revalidate=300")
  @ApiOperation({ summary: "Resolve a published SEO entry by entity or route path." })
  resolveSeo(@Query() query: SeoEntryQueryDto) {
    return this.cmsService.resolveSeoEntry(query);
  }

  @Get("menus")
  @Header("Cache-Control", "public, max-age=60, stale-while-revalidate=300")
  @ApiOperation({ summary: "List published CMS menu items." })
  listMenus(@Query("area") area?: string) {
    return this.cmsService.listPublishedMenuItems(area);
  }

  @Get("sitemap")
  @Header("Cache-Control", "public, max-age=120, stale-while-revalidate=600")
  @ApiOperation({ summary: "List public sitemap entries." })
  sitemap() {
    return this.cmsService.getPublicSitemapEntries();
  }

  @Get("pages/:slug")
  @Header("Cache-Control", "public, max-age=60, stale-while-revalidate=300")
  @ApiOperation({ summary: "Read a published CMS or policy page by slug." })
  getPage(@Param("slug") slug: string) {
    return this.cmsService.getPublishedPage(slug);
  }
}
