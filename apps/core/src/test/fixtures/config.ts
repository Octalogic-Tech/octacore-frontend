// The data of GET http://localhost:5001/api/v1/config (octacore-backend, FastAPI), in the service's own envelope.
// The values are made up.
export const configRow = {
  companyName: 'Test Company LLP',
  companyAddress: '1st Floor, Example House\nSample Town, Goa',
  companyPhone: '91 0000000000',
  companyEmail: 'billing@example.test',
  companyWebsite: 'www.example.test',
  bankAccountName: 'TEST COMPANY LLP',
  bankAccountNumber: '000011112222',
  bankIfsc: 'TEST0000001',
  bankSwift: 'TESTINBB',
  bankBranch: 'Test Bank, Sample Town, India',
  companyGstin: '30AAAAA0000A1Z5',
  companyPan: 'AAAAA0000A',
  companyStateName: 'Goa',
  companyStateCode: '30',
  invoiceNumberPrefix: 'OCTA',
  casualLeavePerMonth: 1,
  sickLeavePerMonth: 0.5,
  leaveStartDate: '2026-12-01',
  workingWeekdays: [1, 2, 3, 4, 5],
  updatedDate: '2026-12-04T08:00:00.000000Z',
};

export const configEnvelope = (data: unknown = configRow) => ({
  statusCode: 200,
  message: 'Successfully fetched config',
  data,
});
