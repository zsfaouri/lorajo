import { describe, expect, it, vi } from "vitest";

const drive = vi.hoisted(() => ({ upload: vi.fn(), download: vi.fn() }));
vi.mock("@/lib/google-drive", () => ({ uploadToGoogleDrive: drive.upload, downloadGoogleDriveFile: drive.download }));

import { MAX_IMAGE_BYTES, driveIdFromUrl, isPrivateAddress, loadTemplateMedia, sniffImageType, uploadTemplateImage, validateMediaUrl } from "@/lib/invite-media";

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);

describe("image checks", () => {
  it("recognises JPEG and PNG by content, not by name", () => {
    expect(sniffImageType(JPEG)).toBe("image/jpeg");
    expect(sniffImageType(PNG)).toBe("image/png");
    expect(sniffImageType(Buffer.from("GIF89a"))).toBeNull();
    expect(sniffImageType(Buffer.from("<svg onload=alert(1)>"))).toBeNull();
    expect(sniffImageType(Buffer.from("RIFFxxxxWEBP"))).toBeNull();
    expect(sniffImageType(Buffer.alloc(0))).toBeNull();
  });
  it("extracts Drive ids from the usual links", () => {
    expect(driveIdFromUrl("https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view?usp=sharing")).toBe("1AbCdEfGhIjKlMnOp");
    expect(driveIdFromUrl("https://drive.google.com/thumbnail?id=1AbCdEfGhIjKlMnOp&sz=w2000")).toBe("1AbCdEfGhIjKlMnOp");
    expect(driveIdFromUrl("https://example.org/file/d/1AbCdEfGhIjKlMnOp")).toBe("");
    expect(driveIdFromUrl("nonsense")).toBe("");
  });
  it("accepts public https URLs only", () => {
    expect(validateMediaUrl("https://cdn.example.org/a.png")).toBe("https://cdn.example.org/a.png");
    expect(validateMediaUrl("")).toBe("");
    for (const bad of ["http://cdn.example.org/a.png", "https://user:pw@cdn.example.org/a.png", "https://localhost/a.png", "https://127.0.0.1/a.png", "https://10.0.0.5/a.png", "https://169.254.169.254/latest", "https://[::1]/a.png", "ftp://x/y", "javascript:alert(1)", "https://x." + "a".repeat(600)]) {
      expect(() => validateMediaUrl(bad), bad).toThrow();
    }
  });
  it("classifies private addresses", () => {
    for (const ip of ["10.1.2.3", "127.0.0.1", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fe80::1", "fd00::1", "::ffff:10.0.0.1"]) expect(isPrivateAddress(ip), ip).toBe(true);
    for (const ip of ["8.8.8.8", "172.32.0.1", "142.250.1.1", "2606:4700::1111"]) expect(isPrivateAddress(ip), ip).toBe(false);
  });
});

describe("upload to Google Drive", () => {
  it("validates, uploads to Drive and returns only a reference (no image bytes)", async () => {
    drive.upload.mockResolvedValue({ id: "DRIVEID1234567", url: "https://drive.google.com/thumbnail?id=DRIVEID1234567&sz=w2000" });
    const ref = await uploadTemplateImage(PNG, "My Invitation (final).PNG");
    expect(ref).toMatchObject({ mediaDriveId: "DRIVEID1234567", mediaMimeType: "image/png", mediaUrl: expect.stringContaining("DRIVEID1234567") });
    expect(ref.mediaName).toMatch(/^invite-My-Invitation-final-\d+\.png$/);
    expect(JSON.stringify(ref)).not.toContain("base64");
    expect(drive.upload.mock.calls[0][0]).toMatchObject({ mimeType: "image/png" });
  });
  it("rejects wrong types, empty and oversized files before contacting Drive", async () => {
    drive.upload.mockClear();
    await expect(uploadTemplateImage(Buffer.from("<svg/>"), "x.png")).rejects.toThrow(/JPEG and PNG/);
    await expect(uploadTemplateImage(Buffer.alloc(0), "x.png")).rejects.toThrow(/empty/);
    await expect(uploadTemplateImage(Buffer.concat([JPEG, Buffer.alloc(MAX_IMAGE_BYTES)]), "x.jpg")).rejects.toThrow(/3 MB/);
    expect(drive.upload).not.toHaveBeenCalled();
  });
  it("reports clearly when Drive is not configured", async () => {
    drive.upload.mockResolvedValue(null);
    await expect(uploadTemplateImage(JPEG, "a.jpg")).rejects.toThrow("DRIVE_NOT_CONFIGURED");
  });
});

describe("loadTemplateMedia", () => {
  it("returns null for a template without an image", async () => {
    expect(await loadTemplateMedia({ mediaUrl: "", mediaDriveId: "", mediaName: "", mediaMimeType: "" })).toBeNull();
  });
  it("downloads Drive files through the service account and checks the content type", async () => {
    drive.download.mockResolvedValueOnce(PNG);
    const m = await loadTemplateMedia({ mediaUrl: "", mediaDriveId: "DRIVEID1234567", mediaName: "a.png", mediaMimeType: "image/png" });
    expect(m).toMatchObject({ mimeType: "image/png", name: "a.png" });
    drive.download.mockResolvedValueOnce(Buffer.from("not an image"));
    await expect(loadTemplateMedia({ mediaUrl: "", mediaDriveId: "DRIVEID1234567", mediaName: "", mediaMimeType: "" })).rejects.toThrow(/JPEG or PNG/);
  });
  it("derives the Drive id from a pasted Drive link", async () => {
    drive.download.mockResolvedValueOnce(JPEG);
    await loadTemplateMedia({ mediaUrl: "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view", mediaDriveId: "", mediaName: "", mediaMimeType: "" });
    expect(drive.download).toHaveBeenLastCalledWith("1AbCdEfGhIjKlMnOp", MAX_IMAGE_BYTES);
  });
  it("refuses to fetch private hosts for pasted URLs (SSRF)", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(loadTemplateMedia({ mediaUrl: "https://10.0.0.1/a.png", mediaDriveId: "", mediaName: "", mediaMimeType: "" })).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
