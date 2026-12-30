/**
 * Privacy policy, terms and the "delete my account / data" page (Dec 2026).
 *
 * Public pages with no login: Google Play asks for a privacy policy link and a page where a
 * user can ask for their account and data to be deleted. They describe both Android apps
 * (EzzyERP for shop owners and staff, Field Sales for salesmen) and the website.
 *
 * Plain text on purpose: what the app really does, in words a shop owner can read. When a
 * feature starts collecting something new (a new permission, a new outside service), add it
 * here in the same change and move LEGAL_UPDATED_ON.
 */
import { EZZY_SUPPORT } from "@/components/support/supportContacts";

export const LEGAL_UPDATED_ON = "30 December 2026";
export const LEGAL_APP_NAME = "EzzyERP";

export type LegalDocId = "privacy" | "terms" | "delete";

export const LEGAL_PATHS: Record<LegalDocId, string> = {
  privacy: "/privacy-policy",
  terms: "/terms",
  delete: "/delete-account",
};

export type LegalSection = { heading: string; paragraphs?: string[]; bullets?: string[] };
export type LegalDoc = { id: LegalDocId; title: string; intro: string; sections: LegalSection[] };

const contactLine = `Email ${EZZY_SUPPORT.email}, call ${EZZY_SUPPORT.callDisplay} or WhatsApp ${EZZY_SUPPORT.whatsappDisplay} (${EZZY_SUPPORT.hours}). Website: ${EZZY_SUPPORT.website}`;

const privacy: LegalDoc = {
  id: "privacy",
  title: "Privacy Policy",
  intro:
    `${LEGAL_APP_NAME} is billing, stock and accounts software for shops and distributors. This policy covers the ${LEGAL_APP_NAME} website, the ${LEGAL_APP_NAME} Android app for shop owners and staff, the Field Sales Android app for salesmen, the Leads Android app for sales staff, and the Ezzy Messages Android app for the shop's WhatsApp messages.`,
  sections: [
    {
      heading: "Who uses the app",
      paragraphs: [
        `A shop (the business) takes ${LEGAL_APP_NAME} for its own work. The shop's owner creates the logins for staff and salesmen; nobody can sign up by themselves inside the app. The shop decides what it enters and who in the shop can see it.`,
      ],
    },
    {
      heading: "What we collect",
      bullets: [
        "Login details: name, email or phone number and password (the password is stored encrypted).",
        "Business records the shop enters: products, stock, purchase and sale bills, payments, accounts, and its customers' and suppliers' names, phone numbers, addresses and GST numbers.",
        "Photos: only pictures you choose to take or upload, such as a product photo or the shop's logo.",
        "Device details needed to run the app: device type, Android version, app version and a notification token if you turn on alerts.",
        "Location (Field Sales app only): the salesman's location during work hours, as described below.",
        "Phone id (Field Sales app only): the id Android gives the app on the salesman's phone, so a salesman's login works only on the salesman's own phone and the location comes from that phone. It is shown to nobody and is removed when the owner presses Reset phone.",
        `WhatsApp messages: what the shop sends through the app, whether it was delivered and read, and the replies customers send, so the shop can read and answer them in the Inbox. Only people the shop has written to through the app count as customers. Chats with anyone else are not saved. The owner of ${LEGAL_APP_NAME} can also see them, to check that every shop's messages go out and to help a shop.`,
        "Official WhatsApp API, only if the shop connects it: the shop's WhatsApp business account, number and the key Meta gives for sending. If that number is not used in the WhatsApp Business app, all messages customers send to it are saved, because they can be read only here.",
        "Usage records: who created or changed a bill and when, kept so the shop can check its own work.",
      ],
    },
    {
      heading: "Permissions the apps ask for",
      bullets: [
        "Camera: to scan barcodes and to take product photos. Nothing is recorded or uploaded unless you take a photo and save it.",
        "Notifications: to show the alerts you turn on (daily report, low stock, bills) and task reminders.",
        "Alarms and reminders (Field Sales and Leads apps): to ring at the exact time you set for a task or a follow-up.",
        "Contacts (Leads app only): the app has no permission to read your contacts. When you tap From contacts, the phone shows your contact list and the app gets only the one name and number you pick.",
        "Files: to save a bill or report as a PDF on the phone when you tap Download.",
        "Location (Field Sales app only): see the next section.",
      ],
    },
    {
      heading: "Location in the Field Sales app",
      paragraphs: [
        "If the shop turns on location sharing, the Field Sales app collects the salesman's precise location during the shop's work hours, including when the app is closed or the phone is locked, so the shop owner can see the day's route and customer visits. A notification stays on the phone the whole time location is being shared.",
        "Before anything is shared, the app shows the salesman a notice with the work hours and asks them to allow it. Nothing is collected outside those hours. Locations are shown only to that shop's owner and managers and are kept for 7 days. They are not used for advertising and are not shared with anyone else.",
        `The ${LEGAL_APP_NAME} owner app does not collect location.`,
      ],
    },
    {
      heading: "How we use the information",
      bullets: [
        "To run the shop's billing, stock, accounts and reports.",
        "To send the messages the shop asks for, such as a bill or payment reminder to its customer on WhatsApp or SMS.",
        "To give support when the shop asks for help, and to keep the service secure and working, such as noticing that a shop's messages stopped going out.",
      ],
      paragraphs: ["We do not sell personal information and we do not show advertisements in the apps."],
    },
    {
      heading: "Who we share it with",
      paragraphs: ["Only the service providers needed to run the app, and only for that purpose:"],
      bullets: [
        "Cloud hosting and database providers that store the shop's records.",
        "Google Firebase Cloud Messaging, to deliver notifications to the phone.",
        "WhatsApp (Meta) and SMS providers, when the shop sends a message to its customer.",
        "A payment gateway, only if the shop turns on online payment collection.",
        "Government GST systems, only when the shop creates an e-invoice or e-way bill.",
        "Authorities, when the law requires it.",
      ],
    },
    {
      heading: "Security",
      paragraphs: [
        "Data travels over an encrypted connection (HTTPS). Each shop's records are kept separate from every other shop's, and staff see only what their role allows.",
      ],
    },
    {
      heading: "How long we keep it",
      paragraphs: [
        "A shop's records are kept while the shop uses the service, because bills and accounts must be kept for tax law. Salesmen's locations are kept for 7 days. When a shop closes its account, its data is deleted on request, except what the law requires us to keep.",
      ],
    },
    {
      heading: "Your choices",
      bullets: [
        "You can turn off camera, notification or location permission in the phone's settings at any time; the feature that needs it stops working.",
        "A staff member or salesman can ask the shop owner to correct or remove their login.",
        "Anyone can ask us to delete their account and data: see the Delete account page.",
        "A customer of a shop who wants their details corrected or removed should ask that shop; we will help the shop do it.",
      ],
    },
    {
      heading: "Children",
      paragraphs: ["The apps are business tools for adults. They are not meant for anyone under 18."],
    },
    {
      heading: "Changes to this policy",
      paragraphs: ["When this policy changes, the new version is put on this page with its date."],
    },
    { heading: "Contact", paragraphs: [contactLine] },
  ],
};

const terms: LegalDoc = {
  id: "terms",
  title: "Terms of Use",
  intro: `These terms apply to the ${LEGAL_APP_NAME} website and the ${LEGAL_APP_NAME} and Field Sales Android apps.`,
  sections: [
    {
      heading: "The service",
      paragraphs: [
        `${LEGAL_APP_NAME} is software for billing, stock, purchase, accounts and reports. A business takes the service from us and gives logins to its own staff. The Android apps are free to install; a login from a business that uses ${LEGAL_APP_NAME} is needed to use them.`,
      ],
    },
    {
      heading: "Your account",
      bullets: [
        "Keep your password private and do not share one login between people.",
        "The business owner is responsible for the logins they create and for what their staff do in the app.",
        "Tell us at once if you think someone else has used your login.",
      ],
    },
    {
      heading: "Your data",
      paragraphs: [
        "The records a business enters belong to that business. We store and process them only to provide the service, as described in the Privacy Policy. The business is responsible for the accuracy of its bills, taxes and accounts, and for having the right to store its customers' details.",
      ],
    },
    {
      heading: "Fair use",
      bullets: [
        "Use the service only for lawful business.",
        "Do not try to get into another business's data, overload the service or copy the software.",
        "Messages sent to customers through the app must follow WhatsApp's and the telecom rules on consent.",
      ],
    },
    {
      heading: "Availability and liability",
      paragraphs: [
        "We work to keep the service running and the data safe, but we cannot promise it will never be interrupted. Tax figures and reports are worked out from what the business enters; please have them checked by your accountant before filing. To the extent the law allows, we are not liable for indirect loss such as lost profit.",
      ],
    },
    {
      heading: "Ending the service",
      paragraphs: [
        "A business can stop using the service at any time and ask for a copy of its data or for its deletion. We may suspend an account that breaks these terms or is unpaid, after giving notice.",
      ],
    },
    {
      heading: "Law",
      paragraphs: ["These terms are governed by the laws of India."],
    },
    { heading: "Contact", paragraphs: [contactLine] },
  ],
};

const deletion: LegalDoc = {
  id: "delete",
  title: "Delete your account and data",
  intro: `How to ask for a ${LEGAL_APP_NAME} or Field Sales login, and the data kept with it, to be deleted.`,
  sections: [
    {
      heading: "How to ask",
      bullets: [
        `Email ${EZZY_SUPPORT.email} from the email address of your login, or WhatsApp ${EZZY_SUPPORT.whatsappDisplay} from your registered mobile number.`,
        "Write the shop's name, your login (email or phone) and that you want the account deleted.",
        "We may call or message to confirm it is really you. Requests are completed within 30 days.",
      ],
    },
    {
      heading: "Staff and salesmen",
      paragraphs: [
        "Your login was created by the shop you work for. The shop owner can remove it at once from Settings, or you can ask us as above. Your login, your notification token and your location history are deleted.",
      ],
    },
    {
      heading: "Shop owners",
      paragraphs: [
        "Deleting the shop's account removes all its logins and its business records: products, stock, bills, customers, suppliers and accounts. Ask for a copy first if you need one; deleted data cannot be brought back.",
      ],
    },
    {
      heading: "What is kept",
      bullets: [
        "Bills and accounting entries a staff member made stay with the shop (the shop must keep them for tax law), without that person's login.",
        "Records we must keep by law, such as our own invoices to the shop, are kept for the period the law requires.",
        "Backups are overwritten within 30 days.",
      ],
    },
    {
      heading: "Delete only some data",
      paragraphs: [
        "You can also ask us to delete part of the data without closing the account, for example a salesman's location history or a customer's details. Write what should be removed in your request.",
      ],
    },
    { heading: "Contact", paragraphs: [contactLine] },
  ],
};

export const LEGAL_DOCS: Record<LegalDocId, LegalDoc> = { privacy, terms, delete: deletion };
