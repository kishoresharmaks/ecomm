import type { MetadataRoute } from "next";
import {
  absoluteUrl,
  aiSearchBotUserAgents,
  aiTrainingBotUserAgents,
  privateRobotsDisallow,
  publicRobotsAllow,
} from "../lib/seo";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: [...publicRobotsAllow],
        disallow: [...privateRobotsDisallow],
      },
      {
        userAgent: [...aiSearchBotUserAgents],
        allow: [...publicRobotsAllow],
        disallow: [...privateRobotsDisallow],
      },
      {
        userAgent: [...aiTrainingBotUserAgents],
        allow: [...publicRobotsAllow],
        disallow: [...privateRobotsDisallow],
      },
    ],
    sitemap: absoluteUrl("/sitemap.xml"),
  };
}
