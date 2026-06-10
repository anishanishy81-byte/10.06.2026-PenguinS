"use client";

import Navbar from "@/components/Navbar";
import Link from "next/link";

export default function ReferralTermsAndConditionsPage() {
  return (
    <div className="min-h-screen bg-white text-slate-900 marketing-dashboard-theme pt-24">
      <Navbar />
      <main className="max-w-4xl mx-auto px-4 sm:px-6 py-6">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-8 shadow-sm">
          <p className="text-xs uppercase tracking-[0.2em] text-slate-500">Refer and Earn</p>
          <h1 className="mt-2 text-2xl sm:text-3xl font-bold text-slate-900">
            PenguinScribe Referral Program - Terms and Conditions
          </h1>
          <p className="mt-3 text-sm text-slate-600">
            <span className="font-semibold text-slate-800">Effective Date:</span> March 27, 2026
            <br />
            <span className="font-semibold text-slate-800">Program Name:</span> PenguinScribe Refer and Earn
            <br />
            <span className="font-semibold text-slate-800">Operated by:</span> PenguinScribe
            <br />
            <span className="font-semibold text-slate-800">Contact:</span> hello@penguinscribe.com
          </p>

          <div className="mt-6 space-y-7 text-sm leading-6 text-slate-700">
            <section>
              <h2 className="text-lg font-bold text-slate-900">1. Overview</h2>
              <p className="mt-2">
                PenguinScribe operates a Refer and Earn program that allows eligible registered users and
                administrators to earn referral income by introducing new clients to PenguinScribe&apos;s paid
                subscription plans. By submitting a referral lead or participating in this program, you agree
                to be bound by these Terms and Conditions in full.
              </p>
            </section>

            <section>
              <h2 className="text-lg font-bold text-slate-900">2. Eligibility</h2>
              <p className="mt-2">
                2.1 Participation in the Refer and Earn program is available exclusively to registered
                PenguinScribe users holding an active account in good standing with the role of User or Admin.
              </p>
              <p className="mt-2">
                2.2 Referrals can only be submitted through the official Refer and Earn page within the
                PenguinScribe platform. Leads submitted outside this channel will not be recognised for payout
                purposes.
              </p>
              <p className="mt-2">
                2.3 PenguinScribe reserves the right to suspend or disqualify any participant who submits
                fraudulent, incomplete, or misleading referral information.
              </p>
            </section>

            <section>
              <h2 className="text-lg font-bold text-slate-900">3. How to Refer</h2>
              <p className="mt-2">
                3.1 To submit a referral, a participant must provide all of the following required information
                through the referral submission form:
              </p>
              <ul className="mt-2 list-disc pl-5 space-y-1">
                <li>Full name of the referred client</li>
                <li>Company name of the referred client</li>
                <li>Email address of the referred client</li>
                <li>Phone number of the referred client</li>
                <li>Participant&apos;s personal email address (for payout communications and confirmations)</li>
              </ul>
              <p className="mt-2">
                3.2 Additional notes about the lead may be optionally included to help the PenguinScribe sales
                team understand context.
              </p>
              <p className="mt-2">
                3.3 Upon successful submission, a unique Referral ID (format: REF-XXXXXXXX) will be generated
                and sent to the participant&apos;s registered personal email address for tracking purposes.
              </p>
            </section>

            <section>
              <h2 className="text-lg font-bold text-slate-900">4. Referral Earning Structure</h2>
              <p className="mt-2">
                <span className="font-semibold text-slate-800">4.1 Earning Rate:</span> Participants earn 30%
                of the net subscription amount paid by the referred client on each billing cycle for which that
                client remains actively subscribed to a paid PenguinScribe plan.
              </p>
              <p className="mt-2">
                <span className="font-semibold text-slate-800">4.2 Recurring Nature:</span> Referral earnings
                are recurring. Payouts continue for each billing cycle (monthly or annual, depending on the
                referred client&apos;s chosen plan) as long as the referred client maintains an active paid
                subscription.
              </p>
              <p className="mt-2">
                <span className="font-semibold text-slate-800">4.3 Payout Timing:</span> Earnings are
                calculated and transferred in alignment with the referred client&apos;s billing structure. For
                example, if the referred client is on a monthly plan, the referral payout is processed monthly;
                if the referred client is on an annual plan, the referral payout is processed annually.
              </p>
              <p className="mt-2">
                <span className="font-semibold text-slate-800">4.4 Per-Lead Annual Cap:</span> The maximum
                referral earning per individual referred lead is INR 10,000 per calendar year, regardless of
                the client&apos;s plan value or billing cycle.
              </p>
              <p className="mt-2">
                <span className="font-semibold text-slate-800">4.5 Total Annual Earnings Cap:</span> The total
                combined referral earnings across all submitted and converted leads for a single participant is
                capped at INR 50,000 per calendar year.
              </p>
              <p className="mt-2">
                <span className="font-semibold text-slate-800">4.6 Maximising Earnings:</span> Higher-value
                subscription plans and longer client retention directly increase a participant&apos;s earning
                potential within the defined caps. Participants are encouraged to refer clients with larger team
                sizes or higher usage requirements to maximise their recurring income.
              </p>
            </section>

            <section>
              <h2 className="text-lg font-bold text-slate-900">5. Payout Conditions</h2>
              <p className="mt-2">
                5.1 Referral earnings are only applicable once the referred client has completed a successful
                subscription payment to PenguinScribe.
              </p>
              <p className="mt-2">
                5.2 Payouts will be processed to the bank account or payment method registered against the
                participant&apos;s PenguinScribe account. Participants are responsible for keeping their payment
                details current.
              </p>
              <p className="mt-2">5.3 PenguinScribe reserves the right to withhold or reverse a payout if:</p>
              <ul className="mt-2 list-disc pl-5 space-y-1">
                <li>The referred client requests a refund or chargeback.</li>
                <li>
                  The referral submission is found to be duplicate, fraudulent, or in violation of these terms.
                </li>
                <li>
                  The qualifying subscription is cancelled, downgraded, or lapsed before the payout processing
                  date.
                </li>
              </ul>
              <p className="mt-2">
                5.4 Referral earnings are subject to applicable taxes. Participants are solely responsible for
                declaring and paying any income tax, GST, or other statutory obligations arising from referral
                payouts.
              </p>
            </section>

            <section>
              <h2 className="text-lg font-bold text-slate-900">6. Duplicate and Conflict Policy</h2>
              <p className="mt-2">
                6.1 Each client (identified by email address or phone number) can only be the subject of one
                active referral submission per organisation account on PenguinScribe.
              </p>
              <p className="mt-2">
                6.2 If a client has already been submitted as a referral lead by another participant within the
                same organisation, the subsequent submission will be rejected with a conflict notice.
              </p>
              <p className="mt-2">
                6.3 If a prospective client is already an existing PenguinScribe customer at the time of
                submission, PenguinScribe reserves the right to disqualify the referral from earning
                eligibility.
              </p>
            </section>

            <section>
              <h2 className="text-lg font-bold text-slate-900">7. Program Limitations and Changes</h2>
              <p className="mt-2">
                7.1 PenguinScribe reserves the right to modify, suspend, or terminate the Refer and Earn program
                at any time with or without prior notice.
              </p>
              <p className="mt-2">
                7.2 Any changes to the earning rate, annual caps, or payout structure will apply prospectively.
                Leads submitted prior to a policy change will be honoured under the policy in force at the time
                of submission, where reasonably practicable.
              </p>
              <p className="mt-2">
                7.3 PenguinScribe&apos;s decision regarding referral eligibility, payout amounts, and dispute
                resolution is final.
              </p>
            </section>

            <section>
              <h2 className="text-lg font-bold text-slate-900">8. Participant Responsibilities</h2>
              <p className="mt-2">
                8.1 Participants must not make false, misleading, or exaggerated claims about PenguinScribe&apos;s
                products or services when referring potential clients.
              </p>
              <p className="mt-2">
                8.2 Participants must not offer personal financial incentives to prospective clients as
                motivation to subscribe to PenguinScribe.
              </p>
              <p className="mt-2">
                8.3 Participants must ensure that any information submitted in a referral form is accurate and
                complete to the best of their knowledge.
              </p>
              <p className="mt-2">
                8.4 PenguinScribe will not be liable for any loss or damage arising from a participant&apos;s
                misrepresentation to a referred client.
              </p>
            </section>

            <section>
              <h2 className="text-lg font-bold text-slate-900">9. Data and Privacy</h2>
              <p className="mt-2">
                9.1 By submitting a referral, participants confirm they have obtained consent from the referred
                client to share their contact information (name, company, email, and phone number) with
                PenguinScribe for the purpose of a sales enquiry.
              </p>
              <p className="mt-2">
                9.2 Referral lead data submitted through the platform is stored securely in accordance with
                PenguinScribe&apos;s Privacy Policy.
              </p>
              <p className="mt-2">
                9.3 Referral data including lead details, submission metadata, and policy snapshots are retained
                for auditing, payout verification, and compliance purposes.
              </p>
            </section>

            <section>
              <h2 className="text-lg font-bold text-slate-900">10. Governing Law</h2>
              <p className="mt-2">
                These Terms and Conditions are governed by and construed in accordance with the laws of India.
                Any disputes arising out of or in connection with this program shall be subject to the exclusive
                jurisdiction of the courts of India.
              </p>
            </section>

            <section>
              <h2 className="text-lg font-bold text-slate-900">11. Contact</h2>
              <p className="mt-2">
                For questions about the Refer and Earn program, payout status, or to raise a dispute, please
                contact:
              </p>
              <p className="mt-2">
                <span className="font-semibold text-slate-800">Email:</span> hello@penguinscribe.com
                <br />
                <span className="font-semibold text-slate-800">Support Portal:</span> Available within your
                PenguinScribe dashboard under Support.
              </p>
            </section>
          </div>

          <p className="mt-8 text-xs text-slate-500 border-t border-slate-200 pt-4">
            PenguinScribe reserves the right to update these terms at any time. The most current version will
            always be available within the platform.
          </p>

          <div className="mt-5">
            <Link
              href="/refer-and-earn"
              className="inline-flex items-center rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Back to Refer and Earn
            </Link>
          </div>
        </section>
      </main>
    </div>
  );
}
