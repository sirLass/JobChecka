import type { Metadata } from "next";
import { PastApplicationForm } from "@/components/past-application-form";
import { Card, CardContent } from "@/components/ui/card";

export const metadata: Metadata = {
  title: "Add a past application",
};

export default function PastApplicationPage() {
  return (
    <section className="mx-auto w-full max-w-2xl">
      <h1 className="mb-2 text-xl font-bold tracking-tight">Add a past application</h1>
      <p className="mb-6 text-sm text-zinc-600">
        Already applied somewhere? Paste the confirmation email and keep it in your tracker.
        Extracted details are suggestions only — correct them before saving.
      </p>
      <Card>
        <CardContent className="p-4 sm:p-6">
          <PastApplicationForm />
        </CardContent>
      </Card>
    </section>
  );
}
