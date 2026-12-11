# Customers

Agent-operated customer registration uses customer-provided identity details, a real Emirates ID image for each side, and a Twilio SMS one-time code for phone verification. The agent records consent before submission. The API validates the submitted fields, encrypts the identity profile and both document images, and creates the customer, contact, consent and KYC case in the scoped database.

Customer records stay pending until an authorized compliance reviewer opens the profile and both images, records document, government ID, AML, OCR and sanctions review results, and makes a versioned case decision. The app does not generate customer identities or document fixtures.