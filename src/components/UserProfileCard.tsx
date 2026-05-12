import React, { useState, useEffect } from 'react';
import { View, Text, Image, StyleSheet, TouchableOpacity, Alert } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { EmployeeService, EmployeeProfile } from '../services/EmployeeService';
import { CompanyService, CompanyDetails } from '../services/CompanyService';

const UserProfileCard: React.FC = () => {
  const [employee, setEmployee] = useState<EmployeeProfile | null>(null);
  const [company, setCompany] = useState<CompanyDetails | null>(null);
  const [employeeAvatar, setEmployeeAvatar] = useState<string | null>(null);
  const [companyLogo, setCompanyLogo] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadUserData();
  }, []);

  const loadUserData = async () => {
    try {
      setLoading(true);

      const employeeProfile = await EmployeeService.getStoredEmployeeProfile();
      setEmployee(employeeProfile);

      const companyDetails = await CompanyService.getStoredCompanyDetails();
      setCompany(companyDetails);

      if (employeeProfile) {
        const avatar = await EmployeeService.getEmployeeAvatar('256');
        setEmployeeAvatar(avatar);
      }

      const logo = await CompanyService.getCompanyLogo();
      setCompanyLogo(logo);

    } catch (error) {
      console.error('❌ Error loading user data:', error);
      Alert.alert('Error', 'Failed to load user profile data');
    } finally {
      setLoading(false);
    }
  };

  const refreshData = async () => {
    try {
      setLoading(true);
      const userIdStr = await AsyncStorage.getItem('user_id');
      const companyIdStr = await AsyncStorage.getItem('company_id');
      
      if (userIdStr && companyIdStr) {
        const userId = parseInt(userIdStr);
        const companyId = parseInt(companyIdStr);
        
        await EmployeeService.fetchAndStoreEmployeeProfile(userId);
        await CompanyService.fetchAndStoreCompanyDetails(companyId);
        await loadUserData();
        
        Alert.alert('Success', 'Profile data refreshed successfully');
      }
    } catch (error) {
      console.error('❌ Error refreshing data:', error);
      Alert.alert('Error', 'Failed to refresh profile data');
    }
  };

  if (loading) {
    return (
      <View style={styles.container}>
        <Text style={styles.loadingText}>Loading profile...</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {company && (
        <View style={styles.companyHeader}>
          {companyLogo && (
            <Image source={{ uri: companyLogo }} style={styles.companyLogo} />
          )}
          <View style={styles.companyInfo}>
            <Text style={styles.companyName}>{company.name}</Text>
            {company.email && <Text style={styles.companyDetail}>{company.email}</Text>}
            {company.phone && <Text style={styles.companyDetail}>{company.phone}</Text>}
          </View>
        </View>
      )}

      {employee && (
        <View style={styles.employeeCard}>
          <View style={styles.employeeHeader}>
            {employeeAvatar ? (
              <Image source={{ uri: employeeAvatar }} style={styles.avatar} />
            ) : (
              <View style={styles.avatarPlaceholder}>
                <Text style={styles.avatarText}>
                  {employee.name.split(' ').map(n => n[0]).join('')}
                </Text>
              </View>
            )}
            <View style={styles.employeeInfo}>
              <Text style={styles.employeeName}>{employee.name}</Text>
              {employee.job_id && (
                <Text style={styles.jobTitle}>{employee.job_id[1]}</Text>
              )}
              {employee.department_id && (
                <Text style={styles.department}>{employee.department_id[1]}</Text>
              )}
            </View>
          </View>

          <View style={styles.contactInfo}>
            {employee.work_email && (
              <Text style={styles.contactItem}>📧 {employee.work_email}</Text>
            )}
            {employee.work_phone && (
              <Text style={styles.contactItem}>📞 {employee.work_phone}</Text>
            )}
            {employee.mobile_phone && (
              <Text style={styles.contactItem}>📱 {employee.mobile_phone}</Text>
            )}
          </View>
        </View>
      )}

      <TouchableOpacity style={styles.refreshButton} onPress={refreshData}>
        <Text style={styles.refreshButtonText}>Refresh Profile Data</Text>
      </TouchableOpacity>

      {!employee && !company && (
        <View style={styles.noDataContainer}>
          <Text style={styles.noDataText}>No profile data found</Text>
          <Text style={styles.noDataSubtext}>Please log in first</Text>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    padding: 16,
    backgroundColor: '#F7F5F8',
  },
  loadingText: {
    textAlign: 'center',
    fontSize: 16,
    color: '#6B7280',
    marginTop: 20,
  },
  companyHeader: {
    flexDirection: 'row',
    backgroundColor: 'white',
    padding: 16,
    borderRadius: 14,
    marginBottom: 16,
    alignItems: 'center',
  },
  companyLogo: {
    width: 60,
    height: 60,
    borderRadius: 14,
    marginRight: 12,
  },
  companyInfo: {
    flex: 1,
  },
  companyName: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#2F2F2F',
    marginBottom: 4,
  },
  companyDetail: {
    fontSize: 14,
    color: '#6B7280',
    marginBottom: 2,
  },
  employeeCard: {
    backgroundColor: 'white',
    borderRadius: 14,
    padding: 16,
    marginBottom: 16,
  },
  employeeHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
  },
  avatar: {
    width: 80,
    height: 80,
    borderRadius: 40,
    marginRight: 16,
  },
  avatarPlaceholder: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: '#875A7B',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 16,
  },
  avatarText: {
    color: 'white',
    fontSize: 24,
    fontWeight: 'bold',
  },
  employeeInfo: {
    flex: 1,
  },
  employeeName: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#2F2F2F',
    marginBottom: 4,
  },
  jobTitle: {
    fontSize: 16,
    color: '#875A7B',
    fontWeight: '600',
    marginBottom: 2,
  },
  department: {
    fontSize: 14,
    color: '#6B7280',
  },
  contactInfo: {
    borderTopWidth: 1,
    borderTopColor: '#E3DCE1',
    paddingTop: 16,
  },
  contactItem: {
    fontSize: 14,
    color: '#6B7280',
    marginBottom: 8,
  },
  refreshButton: {
    backgroundColor: '#875A7B',
    padding: 12,
    borderRadius: 14,
    alignItems: 'center',
    marginBottom: 16,
  },
  refreshButtonText: {
    color: 'white',
    fontSize: 16,
    fontWeight: '600',
  },
  noDataContainer: {
    alignItems: 'center',
    padding: 32,
  },
  noDataText: {
    fontSize: 18,
    color: '#9CA3AF',
    fontWeight: '600',
    marginBottom: 8,
  },
  noDataSubtext: {
    fontSize: 14,
    color: '#D0C6CC',
  },
});

export default UserProfileCard;



