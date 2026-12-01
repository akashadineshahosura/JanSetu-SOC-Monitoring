"use strict";

const serviceCatalog = [
    {
        id: "birth-certificate",
        label: "Birth Certificate",
        fields: [
            { name: "childName", label: "Child's full name", type: "text", maxLength: 100 },
            { name: "dateOfBirth", label: "Date of birth", type: "date", notFuture: true },
            { name: "placeOfBirth", label: "Place of birth (hospital or town)", type: "text", maxLength: 120 },
            { name: "fatherName", label: "Father's full name", type: "text", maxLength: 100 },
            { name: "motherName", label: "Mother's full name", type: "text", maxLength: 100 },
            { name: "residentialAddress", label: "Family residential address", type: "textarea", maxLength: 300 }
        ]
    },
    {
        id: "death-certificate",
        label: "Death Certificate",
        fields: [
            { name: "deceasedName", label: "Deceased person's full name", type: "text", maxLength: 100 },
            { name: "dateOfDeath", label: "Date of death", type: "date", notFuture: true },
            { name: "placeOfDeath", label: "Place of death", type: "text", maxLength: 120 },
            { name: "applicantRelationship", label: "Your relationship to the person", type: "select", options: ["Spouse", "Child", "Parent", "Sibling", "Other"] },
            { name: "certificatePurpose", label: "Purpose of the certificate", type: "textarea", maxLength: 300 }
        ]
    },
    {
        id: "income-certificate",
        label: "Income Certificate",
        fields: [
            { name: "annualFamilyIncome", label: "Approximate annual family income (INR)", type: "number", min: 0, max: 1000000000 },
            { name: "incomeSource", label: "Main source of income", type: "select", options: ["Employment", "Self-employed", "Agriculture", "Pension", "Other"] },
            { name: "occupation", label: "Your occupation", type: "text", maxLength: 100 },
            { name: "certificatePurpose", label: "Purpose of the certificate", type: "textarea", maxLength: 300 }
        ]
    },
    {
        id: "caste-certificate",
        label: "Caste Certificate",
        fields: [
            { name: "communityName", label: "Community name", type: "text", maxLength: 100 },
            { name: "category", label: "Requested category", type: "select", options: ["SC", "ST", "OBC", "Other"] },
            { name: "stateAndDistrict", label: "State and district", type: "text", maxLength: 120 },
            { name: "certificatePurpose", label: "Purpose of the certificate", type: "textarea", maxLength: 300 }
        ]
    },
    {
        id: "residence-certificate",
        label: "Residence Certificate",
        fields: [
            { name: "residentialAddress", label: "Current residential address", type: "textarea", maxLength: 300 },
            { name: "district", label: "District", type: "text", maxLength: 100 },
            { name: "state", label: "State or union territory", type: "text", maxLength: 100 },
            { name: "residingSince", label: "Residing at this address since", type: "date", notFuture: true },
            { name: "certificatePurpose", label: "Purpose of the certificate", type: "textarea", maxLength: 300 }
        ]
    },
    {
        id: "pension-services",
        label: "Pension Services",
        fields: [
            { name: "pensionType", label: "Pension service", type: "select", options: ["Old-age pension", "Widow pension", "Disability pension", "Other"] },
            { name: "dateOfBirth", label: "Date of birth", type: "date", notFuture: true },
            { name: "applicationType", label: "Request type", type: "select", options: ["New application", "Renewal", "Enquiry"] },
            { name: "requestDetails", label: "Tell us about your request", type: "textarea", maxLength: 300 }
        ]
    }
];

if (typeof module !== "undefined" && module.exports) {
    module.exports = serviceCatalog;
} else {
    globalThis.JanSetuServiceCatalog = serviceCatalog;
}
