import type { CSSProperties } from "react";

import { getSiteTexts } from "@/lib/site-text-server";

/**
 * Page not found. This reproduces the framework's built-in 404 screen exactly (same markup and
 * styles) so the look is unchanged, with the two texts and the tab title now editable in
 * Admin > Site texts > Errors. The screen has no language, so the English values are used.
 */
const styles: Record<"error" | "h1" | "desc" | "h2", CSSProperties> = {
  error: {
    fontFamily: 'system-ui,"Segoe UI",Roboto,Helvetica,Arial,sans-serif,"Apple Color Emoji","Segoe UI Emoji"',
    height: "100vh",
    textAlign: "center",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
  },
  desc: { display: "inline-block" },
  h1: { display: "inline-block", margin: "0 20px 0 0", padding: "0 23px 0 0", fontSize: 24, fontWeight: 500, verticalAlign: "top", lineHeight: "49px" },
  h2: { fontSize: 14, fontWeight: 400, lineHeight: "49px", margin: 0 },
};

export default async function NotFound() {
  const texts = await getSiteTexts("en");
  return (
    <>
      <title>{texts["notFound.title"]}</title>
      <div style={styles.error}>
        <div>
          <style
            dangerouslySetInnerHTML={{
              __html:
                "body{color:#000;background:#fff;margin:0}.next-error-h1{border-right:1px solid rgba(0,0,0,.3)}@media (prefers-color-scheme:dark){body{color:#fff;background:#000}.next-error-h1{border-right:1px solid rgba(255,255,255,.3)}}",
            }}
          />
          <h1 className="next-error-h1" style={styles.h1}>
            {texts["notFound.code"]}
          </h1>
          <div style={styles.desc}>
            <h2 style={styles.h2}>{texts["notFound.message"]}</h2>
          </div>
        </div>
      </div>
    </>
  );
}
