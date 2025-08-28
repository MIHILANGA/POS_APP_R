import database from '../database';
import Company from '../database/models/Company';
import AsyncStorage from '@react-native-async-storage/async-storage';

export interface CompanyDetails {
  id: number;
  name: string;
  street?: string;
  street2?: string;
  city?: string;
  state_id?: [number, string];
  zip?: string;
  country_id?: [number, string];
  phone?: string;
  mobile?: string;
  email?: string;
  website?: string;
  vat?: string;
  company_registry?: string;
  logo?: string; // Base64 encoded company logo
  currency_id?: [number, string];
  currency_name?: string;
  currency_symbol?: string;
  partner_id?: [number, string];
  report_header?: string;
  report_footer?: string;
  paperformat_id?: [number, string];
  external_report_layout_id?: [number, string];
  base_onboarding_company_state?: string;
  favicon?: string;
  font?: string;
  primary_color?: string;
  secondary_color?: string;
}

export class CompanyService {
  // Fetch company details from Odoo and store in WatermelonDB and AsyncStorage
  static async fetchAndStoreCompanyDetails(companyId: number): Promise<Company | null> {
    try {
      console.log('🏢 Fetching company details for ID:', companyId);

      // Get session info from AsyncStorage
      const serverAddress = await AsyncStorage.getItem('lastServerAddress');
      const session_id = await AsyncStorage.getItem('session_id');

      if (!serverAddress || !session_id) {
        throw new Error('Missing server address or session ID');
      }

      // Fetch company details from Odoo with expanded fields
      const payload = {
        jsonrpc: '2.0',
        method: 'call',
        params: {
          model: 'res.company',
          method: 'read',
          args: [[companyId]],
          kwargs: {
            fields: [
              'id', 'name', 'street', 'street2', 'city', 'state_id', 'zip', 'country_id',
              'phone', 'mobile', 'email', 'website', 'vat', 'company_registry',
              'logo', 'currency_id', 'partner_id', 'report_header', 'report_footer',
              'paperformat_id', 'external_report_layout_id', 'base_onboarding_company_state',
              'favicon', 'font', 'primary_color', 'secondary_color'
            ],
          },
        },
        id: new Date().getTime(),
      };

      console.log('🔄 Fetching company from Odoo...');
      const response = await fetch(`${serverAddress}/web/dataset/call_kw/res.company/read`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Cookie': `session_id=${session_id}`,
        },
        body: JSON.stringify(payload),
        credentials: 'include',
      });

      const data = await response.json();
      console.log('📥 Company response from Odoo:', data);

      if (data.error) {
        throw new Error(data.error.data?.message || 'Failed to fetch company details');
      }

      if (!data.result || !Array.isArray(data.result) || data.result.length === 0) {
        throw new Error('No company data received');
      }

      const companyData = data.result[0];

      // Fetch currency details if currency_id exists
      let currencyName = null;
      let currencySymbol = null;

      if (companyData.currency_id && Array.isArray(companyData.currency_id)) {
        try {
          const currencyPayload = {
            jsonrpc: '2.0',
            method: 'call',
            params: {
              model: 'res.currency',
              method: 'read',
              args: [[companyData.currency_id[0]]],
              kwargs: {
                fields: ['name', 'symbol'],
              },
            },
            id: new Date().getTime(),
          };

          const currencyResponse = await fetch(`${serverAddress}/web/dataset/call_kw/res.currency/read`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Cookie': `session_id=${session_id}`,
            },
            body: JSON.stringify(currencyPayload),
            credentials: 'include',
          });

          const currencyData = await currencyResponse.json();
          if (currencyData.result && currencyData.result[0]) {
            currencyName = currencyData.result[0].name;
            currencySymbol = currencyData.result[0].symbol;
          }
        } catch (error) {
          console.warn('⚠️ Failed to fetch currency details:', error);
        }
      }

      // Store complete company details in AsyncStorage
      const companyDetails: CompanyDetails = {
        ...companyData,
        currency_name: currencyName,
        currency_symbol: currencySymbol,
      };
      
      await AsyncStorage.setItem('company_details', JSON.stringify(companyDetails));
      console.log('✅ Company details stored in AsyncStorage:', {
        id: companyDetails.id,
        name: companyDetails.name,
        email: companyDetails.email,
        phone: companyDetails.phone,
        hasLogo: !!companyDetails.logo,
      });

      // Store company in WatermelonDB
      const company = await this.storeCompanyInDB(companyData, currencyName, currencySymbol);
      console.log('✅ Company stored successfully in WatermelonDB:', company.name);

      return company;
    } catch (error) {
      console.error('❌ Error fetching company details:', error);
      throw error;
    }
  }

  // Store company data in WatermelonDB
  static async storeCompanyInDB(
    companyData: any,
    currencyName: string | null,
    currencySymbol: string | null
  ): Promise<Company> {
    const companiesCollection = database.collections.get<Company>('companies');

    // Check if company already exists
    const existingCompanies = await companiesCollection.query().fetch();

    // Clear existing companies (we only store one active company)
    if (existingCompanies.length > 0) {
      await database.write(async () => {
        await Promise.all(existingCompanies.map(company => company.destroyPermanently()));
      });
    }

    // Create new company record
    const company = await database.write(async () => {
      return await companiesCollection.create(companyRecord => {
        companyRecord.odooId = companyData.id;
        companyRecord.name = companyData.name || '';
        companyRecord.street = companyData.street || null;
        companyRecord.street2 = companyData.street2 || null;
        companyRecord.city = companyData.city || null;
        companyRecord.stateId = Array.isArray(companyData.state_id) ? companyData.state_id[0] : companyData.state_id || null;
        companyRecord.zip = companyData.zip || null;
        companyRecord.countryId = Array.isArray(companyData.country_id) ? companyData.country_id[0] : companyData.country_id || null;
        companyRecord.phone = companyData.phone || null;
        companyRecord.mobile = companyData.mobile || null;
        companyRecord.email = companyData.email || null;
        companyRecord.website = companyData.website || null;
        companyRecord.vat = companyData.vat || null;
        companyRecord.companyRegistry = companyData.company_registry || null;
        companyRecord.logo = companyData.logo || null;
        companyRecord.currencyId = Array.isArray(companyData.currency_id) ? companyData.currency_id[0] : companyData.currency_id || null;
        companyRecord.currencyName = currencyName;
        companyRecord.currencySymbol = currencySymbol;
        companyRecord.isActive = true;
      });
    });

    return company;
  }

  // Get stored company details from AsyncStorage
  static async getStoredCompanyDetails(): Promise<CompanyDetails | null> {
    try {
      const companyData = await AsyncStorage.getItem('company_details');
      if (companyData) {
        return JSON.parse(companyData) as CompanyDetails;
      }
      return null;
    } catch (error) {
      console.error('❌ Error getting stored company details:', error);
      return null;
    }
  }

  // Get company logo as base64 string
  static async getCompanyLogo(): Promise<string | null> {
    try {
      const companyDetails = await this.getStoredCompanyDetails();
      if (companyDetails && companyDetails.logo) {
        // Return the base64 image data (already includes data:image/jpeg;base64, prefix from Odoo)
        return companyDetails.logo.startsWith('data:') 
          ? companyDetails.logo 
          : `data:image/jpeg;base64,${companyDetails.logo}`;
      }
      return null;
    } catch (error) {
      console.error('❌ Error getting company logo:', error);
      return null;
    }
  }

  // Get stored company details
  static async getStoredCompany(): Promise<Company | null> {
    try {
      const companiesCollection = database.collections.get<Company>('companies');
      const companies = await companiesCollection.query().fetch();

      if (companies.length > 0) {
        return companies[0]; // Return the first (and should be only) company
      }

      return null;
    } catch (error) {
      console.error('❌ Error getting stored company:', error);
      return null;
    }
  }

  // Get company details for receipt printing
  static async getCompanyForReceipt(): Promise<{
    name: string;
    address: string[];
    phone: string | null;
    email: string | null;
    website: string | null;
    vat: string | null;
    logo: string | null;
    currencySymbol: string;
  } | null> {
    try {
      const company = await this.getStoredCompany();

      if (!company) {
        return null;
      }

      // Format address
      const addressParts = [];
      if (company.street) {
        addressParts.push(company.street);
      }
      if (company.street2) {
        addressParts.push(company.street2);
      }
      if (company.city) {
        addressParts.push(company.city);
      }
      if (company.zip) {
        addressParts.push(company.zip);
      }

      return {
        name: company.name,
        address: addressParts,
        phone: company.phone || company.mobile,
        email: company.email,
        website: company.website,
        vat: company.vat,
        logo: company.logo,
        currencySymbol: company.currencySymbol || 'Rs',
      };
    } catch (error) {
      console.error('❌ Error getting company for receipt:', error);
      return null;
    }
  }

  // Clear company data (for logout)
  static async clearCompanyData(): Promise<void> {
    try {
      // Clear from WatermelonDB
      const companiesCollection = database.collections.get<Company>('companies');
      const companies = await companiesCollection.query().fetch();

      if (companies.length > 0) {
        await database.write(async () => {
          await Promise.all(companies.map(company => company.destroyPermanently()));
        });
      }

      // Clear from AsyncStorage
      await AsyncStorage.removeItem('company_details');

      console.log('✅ Company data cleared from both WatermelonDB and AsyncStorage');
    } catch (error) {
      console.error('❌ Error clearing company data:', error);
    }
  }
}
