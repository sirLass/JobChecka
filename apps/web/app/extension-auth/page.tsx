import type { Metadata } from "next";
import { ExtensionAuth } from "@/components/extension-auth";

export const metadata: Metadata = {
  title: "Connect the extension",
};

export default function ExtensionAuthPage() {
  return <ExtensionAuth />;
}
