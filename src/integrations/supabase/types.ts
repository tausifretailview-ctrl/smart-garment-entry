export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "13.0.5"
  }
  public: {
    Tables: {
      _backup_ranawat_products_20260726: {
        Row: {
          category: string | null
          id: string | null
          style: string | null
        }
        ComputedFields: never
        Insert: {
          category?: string | null
          id?: string | null
          style?: string | null
        }
        Update: {
          category?: string | null
          id?: string | null
          style?: string | null
        }
        Relationships: []
      }
      academic_years: {
        Row: {
          created_at: string | null
          end_date: string
          id: string
          is_current: boolean | null
          organization_id: string
          start_date: string
          updated_at: string | null
          year_name: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          end_date: string
          id?: string
          is_current?: boolean | null
          organization_id: string
          start_date: string
          updated_at?: string | null
          year_name: string
        }
        Update: {
          created_at?: string | null
          end_date?: string
          id?: string
          is_current?: boolean | null
          organization_id?: string
          start_date?: string
          updated_at?: string | null
          year_name?: string
        }
        Relationships: [
          {
            foreignKeyName: "academic_years_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "academic_years_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      account_ledgers: {
        Row: {
          account_name: string
          account_type: string
          created_at: string | null
          current_balance: number | null
          id: string
          opening_balance: number | null
          organization_id: string
          parent_account_id: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          account_name: string
          account_type: string
          created_at?: string | null
          current_balance?: number | null
          id?: string
          opening_balance?: number | null
          organization_id: string
          parent_account_id?: string | null
          updated_at?: string | null
        }
        Update: {
          account_name?: string
          account_type?: string
          created_at?: string | null
          current_balance?: number | null
          id?: string
          opening_balance?: number | null
          organization_id?: string
          parent_account_id?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "account_ledgers_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "account_ledgers_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "account_ledgers_parent_account_id_fkey"
            columns: ["parent_account_id"]
            isOneToOne: false
            referencedRelation: "account_ledgers"
            referencedColumns: ["id"]
          },
        ]
      }
      advance_booking_attempts: {
        Row: {
          advance_id: string | null
          amount: number | null
          created_at: string
          customer_id: string | null
          customer_name: string | null
          error_message: string | null
          id: string
          organization_id: string
          payment_method: string | null
          status: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          advance_id?: string | null
          amount?: number | null
          created_at?: string
          customer_id?: string | null
          customer_name?: string | null
          error_message?: string | null
          id?: string
          organization_id: string
          payment_method?: string | null
          status?: string
          user_id?: string | null
        }
        Update: {
          advance_id?: string | null
          amount?: number | null
          created_at?: string
          customer_id?: string | null
          customer_name?: string | null
          error_message?: string | null
          id?: string
          organization_id?: string
          payment_method?: string | null
          status?: string
          user_id?: string | null
        }
        Relationships: []
      }
      advance_refunds: {
        Row: {
          advance_id: string
          created_at: string | null
          created_by: string | null
          id: string
          organization_id: string
          payment_method: string | null
          reason: string | null
          refund_amount: number
          refund_date: string
          refund_number: string | null
          voucher_entry_id: string | null
        }
        ComputedFields: never
        Insert: {
          advance_id: string
          created_at?: string | null
          created_by?: string | null
          id?: string
          organization_id: string
          payment_method?: string | null
          reason?: string | null
          refund_amount: number
          refund_date?: string
          refund_number?: string | null
          voucher_entry_id?: string | null
        }
        Update: {
          advance_id?: string
          created_at?: string | null
          created_by?: string | null
          id?: string
          organization_id?: string
          payment_method?: string | null
          reason?: string | null
          refund_amount?: number
          refund_date?: string
          refund_number?: string | null
          voucher_entry_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "advance_refunds_advance_id_fkey"
            columns: ["advance_id"]
            isOneToOne: false
            referencedRelation: "customer_advances"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "advance_refunds_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "advance_refunds_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "advance_refunds_voucher_entry_id_fkey"
            columns: ["voucher_entry_id"]
            isOneToOne: false
            referencedRelation: "voucher_entries"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_assistant_usage: {
        Row: {
          created_at: string
          id: string
          organization_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          organization_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          organization_id?: string
          user_id?: string
        }
        Relationships: []
      }
      app_error_logs: {
        Row: {
          additional_context: Json | null
          browser_info: Json | null
          created_at: string
          error_code: string | null
          error_message: string
          error_stack: string | null
          id: string
          operation: string
          organization_id: string | null
          page_path: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          additional_context?: Json | null
          browser_info?: Json | null
          created_at?: string
          error_code?: string | null
          error_message: string
          error_stack?: string | null
          id?: string
          operation: string
          organization_id?: string | null
          page_path?: string | null
          user_id?: string | null
        }
        Update: {
          additional_context?: Json | null
          browser_info?: Json | null
          created_at?: string
          error_code?: string | null
          error_message?: string
          error_stack?: string | null
          id?: string
          operation?: string
          organization_id?: string | null
          page_path?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "app_error_logs_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "app_error_logs_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      app_timing_samples: {
        Row: {
          detail: Json | null
          device: string | null
          id: number
          metric: string
          ms: number
          organization_id: string
          recorded_at: string
          screen: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          detail?: Json | null
          device?: string | null
          id?: number
          metric: string
          ms: number
          organization_id: string
          recorded_at?: string
          screen: string
          user_id?: string | null
        }
        Update: {
          detail?: Json | null
          device?: string | null
          id?: number
          metric?: string
          ms?: number
          organization_id?: string
          recorded_at?: string
          screen?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "app_timing_samples_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "app_timing_samples_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      audit_logs: {
        Row: {
          action: string
          created_at: string | null
          entity_id: string | null
          entity_type: string
          id: string
          ip_address: string | null
          metadata: Json | null
          new_values: Json | null
          old_values: Json | null
          organization_id: string | null
          user_agent: string | null
          user_email: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          created_at?: string | null
          entity_id?: string | null
          entity_type: string
          id?: string
          ip_address?: string | null
          metadata?: Json | null
          new_values?: Json | null
          old_values?: Json | null
          organization_id?: string | null
          user_agent?: string | null
          user_email?: string | null
          user_id?: string | null
        }
        Update: {
          action?: string
          created_at?: string | null
          entity_id?: string | null
          entity_type?: string
          id?: string
          ip_address?: string | null
          metadata?: Json | null
          new_values?: Json | null
          old_values?: Json | null
          organization_id?: string | null
          user_agent?: string | null
          user_email?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "audit_logs_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "audit_logs_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      audit_logs_archive: {
        Row: {
          action: string
          archived_at: string
          created_at: string | null
          entity_id: string | null
          entity_type: string
          id: string
          ip_address: string | null
          metadata: Json | null
          new_values: Json | null
          old_values: Json | null
          organization_id: string | null
          user_agent: string | null
          user_email: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          archived_at?: string
          created_at?: string | null
          entity_id?: string | null
          entity_type: string
          id: string
          ip_address?: string | null
          metadata?: Json | null
          new_values?: Json | null
          old_values?: Json | null
          organization_id?: string | null
          user_agent?: string | null
          user_email?: string | null
          user_id?: string | null
        }
        Update: {
          action?: string
          archived_at?: string
          created_at?: string | null
          entity_id?: string | null
          entity_type?: string
          id?: string
          ip_address?: string | null
          metadata?: Json | null
          new_values?: Json | null
          old_values?: Json | null
          organization_id?: string | null
          user_agent?: string | null
          user_email?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      backup_deejay_colour_30dec: {
        Row: {
          old_color: string | null
          saved_at: string | null
          variant_id: string | null
        }
        ComputedFields: never
        Insert: {
          old_color?: string | null
          saved_at?: string | null
          variant_id?: string | null
        }
        Update: {
          old_color?: string | null
          saved_at?: string | null
          variant_id?: string | null
        }
        Relationships: []
      }
      backup_deejay_default_price_1jan: {
        Row: {
          default_sale_price: number | null
          id: string | null
          saved_at: string | null
        }
        ComputedFields: never
        Insert: {
          default_sale_price?: number | null
          id?: string | null
          saved_at?: string | null
        }
        Update: {
          default_sale_price?: number | null
          id?: string | null
          saved_at?: string | null
        }
        Relationships: []
      }
      backup_deejay_product_group_26dec: {
        Row: {
          backed_up_at: string | null
          id: string | null
          size_group_id: string | null
        }
        ComputedFields: never
        Insert: {
          backed_up_at?: string | null
          id?: string | null
          size_group_id?: string | null
        }
        Update: {
          backed_up_at?: string | null
          id?: string | null
          size_group_id?: string | null
        }
        Relationships: []
      }
      backup_deejay_sale_price_18dec: {
        Row: {
          barcode: string | null
          id: string | null
          mrp: number | null
          sale_price: number | null
          saved_at: string | null
        }
        ComputedFields: never
        Insert: {
          barcode?: string | null
          id?: string | null
          mrp?: number | null
          sale_price?: number | null
          saved_at?: string | null
        }
        Update: {
          barcode?: string | null
          id?: string | null
          mrp?: number | null
          sale_price?: number | null
          saved_at?: string | null
        }
        Relationships: []
      }
      backup_deejay_sale_price_1jan: {
        Row: {
          id: string | null
          sale_price: number | null
          saved_at: string | null
        }
        ComputedFields: never
        Insert: {
          id?: string | null
          sale_price?: number | null
          saved_at?: string | null
        }
        Update: {
          id?: string | null
          sale_price?: number | null
          saved_at?: string | null
        }
        Relationships: []
      }
      backup_deejay_size_group_26dec: {
        Row: {
          backed_up_at: string | null
          id: string | null
          size_group_id: string | null
        }
        ComputedFields: never
        Insert: {
          backed_up_at?: string | null
          id?: string | null
          size_group_id?: string | null
        }
        Update: {
          backed_up_at?: string | null
          id?: string | null
          size_group_id?: string | null
        }
        Relationships: []
      }
      backup_deejay_size_groups_26dec: {
        Row: {
          backed_up_at: string | null
          group_name: string | null
          id: string | null
          sizes: Json | null
        }
        ComputedFields: never
        Insert: {
          backed_up_at?: string | null
          group_name?: string | null
          id?: string | null
          sizes?: Json | null
        }
        Update: {
          backed_up_at?: string | null
          group_name?: string | null
          id?: string | null
          sizes?: Json | null
        }
        Relationships: []
      }
      backup_dispatch_runs: {
        Row: {
          created_at: string
          error_message: string | null
          http_request_id: number | null
          id: string
          status: string
          ticket_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          error_message?: string | null
          http_request_id?: number | null
          id?: string
          status: string
          ticket_id?: string | null
        }
        Update: {
          created_at?: string
          error_message?: string | null
          http_request_id?: number | null
          id?: string
          status?: string
          ticket_id?: string | null
        }
        Relationships: []
      }
      backup_dispatch_tickets: {
        Row: {
          created_at: string
          expires_at: string
          id: string
          token: string
          used_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          expires_at: string
          id?: string
          token: string
          used_at?: string | null
        }
        Update: {
          created_at?: string
          expires_at?: string
          id?: string
          token?: string
          used_at?: string | null
        }
        Relationships: []
      }
      backup_jindal_barcode_26dec: {
        Row: {
          id: string
          new_barcode: string | null
          old_barcode: string | null
          saved_at: string | null
        }
        ComputedFields: never
        Insert: {
          id: string
          new_barcode?: string | null
          old_barcode?: string | null
          saved_at?: string | null
        }
        Update: {
          id?: string
          new_barcode?: string | null
          old_barcode?: string | null
          saved_at?: string | null
        }
        Relationships: []
      }
      backup_jindal_default_price_1jan: {
        Row: {
          default_sale_price: number | null
          id: string | null
          saved_at: string | null
        }
        ComputedFields: never
        Insert: {
          default_sale_price?: number | null
          id?: string | null
          saved_at?: string | null
        }
        Update: {
          default_sale_price?: number | null
          id?: string | null
          saved_at?: string | null
        }
        Relationships: []
      }
      backup_jindal_none_sizes_25dec: {
        Row: {
          active: boolean | null
          barcode: string | null
          barcode_source: string | null
          color: string | null
          created_at: string | null
          current_stock: number | null
          deleted_at: string | null
          deleted_by: string | null
          group_stock_key: string | null
          id: string | null
          is_dc_product: boolean | null
          last_purchase_date: string | null
          last_purchase_mrp: number | null
          last_purchase_pur_price: number | null
          last_purchase_sale_price: number | null
          mrp: number | null
          opening_qty: number | null
          organization_id: string | null
          pack_pcs: number | null
          product_id: string | null
          pur_price: number | null
          sale_price: number | null
          size: string | null
          stock_qty: number | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean | null
          barcode?: string | null
          barcode_source?: string | null
          color?: string | null
          created_at?: string | null
          current_stock?: number | null
          deleted_at?: string | null
          deleted_by?: string | null
          group_stock_key?: string | null
          id?: string | null
          is_dc_product?: boolean | null
          last_purchase_date?: string | null
          last_purchase_mrp?: number | null
          last_purchase_pur_price?: number | null
          last_purchase_sale_price?: number | null
          mrp?: number | null
          opening_qty?: number | null
          organization_id?: string | null
          pack_pcs?: number | null
          product_id?: string | null
          pur_price?: number | null
          sale_price?: number | null
          size?: string | null
          stock_qty?: number | null
          updated_at?: string | null
        }
        Update: {
          active?: boolean | null
          barcode?: string | null
          barcode_source?: string | null
          color?: string | null
          created_at?: string | null
          current_stock?: number | null
          deleted_at?: string | null
          deleted_by?: string | null
          group_stock_key?: string | null
          id?: string | null
          is_dc_product?: boolean | null
          last_purchase_date?: string | null
          last_purchase_mrp?: number | null
          last_purchase_pur_price?: number | null
          last_purchase_sale_price?: number | null
          mrp?: number | null
          opening_qty?: number | null
          organization_id?: string | null
          pack_pcs?: number | null
          product_id?: string | null
          pur_price?: number | null
          sale_price?: number | null
          size?: string | null
          stock_qty?: number | null
          updated_at?: string | null
        }
        Relationships: []
      }
      backup_jindal_product_group_26dec: {
        Row: {
          id: string
          new_group: string | null
          old_group: string | null
          saved_at: string | null
        }
        ComputedFields: never
        Insert: {
          id: string
          new_group?: string | null
          old_group?: string | null
          saved_at?: string | null
        }
        Update: {
          id?: string
          new_group?: string | null
          old_group?: string | null
          saved_at?: string | null
        }
        Relationships: []
      }
      backup_jindal_sale_price_1jan: {
        Row: {
          id: string | null
          sale_price: number | null
          saved_at: string | null
        }
        ComputedFields: never
        Insert: {
          id?: string | null
          sale_price?: number | null
          saved_at?: string | null
        }
        Update: {
          id?: string | null
          sale_price?: number | null
          saved_at?: string | null
        }
        Relationships: []
      }
      backup_jindal_size_group_20dec: {
        Row: {
          old_size_group_id: string | null
          product_id: string | null
          saved_at: string | null
        }
        ComputedFields: never
        Insert: {
          old_size_group_id?: string | null
          product_id?: string | null
          saved_at?: string | null
        }
        Update: {
          old_size_group_id?: string | null
          product_id?: string | null
          saved_at?: string | null
        }
        Relationships: []
      }
      backup_jindal_size_lists_26dec: {
        Row: {
          group_name: string | null
          id: string | null
          saved_at: string | null
          sizes: Json | null
        }
        ComputedFields: never
        Insert: {
          group_name?: string | null
          id?: string | null
          saved_at?: string | null
          sizes?: Json | null
        }
        Update: {
          group_name?: string | null
          id?: string | null
          saved_at?: string | null
          sizes?: Json | null
        }
        Relationships: []
      }
      backup_logs: {
        Row: {
          backup_type: string
          completed_at: string | null
          created_at: string
          drive_file_id: string | null
          drive_file_link: string | null
          error_message: string | null
          file_name: string | null
          file_size: number | null
          id: string
          organization_id: string
          records_count: Json | null
          started_at: string
          status: string
          storage_path: string | null
          tables_included: string[] | null
        }
        ComputedFields: never
        Insert: {
          backup_type: string
          completed_at?: string | null
          created_at?: string
          drive_file_id?: string | null
          drive_file_link?: string | null
          error_message?: string | null
          file_name?: string | null
          file_size?: number | null
          id?: string
          organization_id: string
          records_count?: Json | null
          started_at?: string
          status: string
          storage_path?: string | null
          tables_included?: string[] | null
        }
        Update: {
          backup_type?: string
          completed_at?: string | null
          created_at?: string
          drive_file_id?: string | null
          drive_file_link?: string | null
          error_message?: string | null
          file_name?: string | null
          file_size?: number | null
          id?: string
          organization_id?: string
          records_count?: Json | null
          started_at?: string
          status?: string
          storage_path?: string | null
          tables_included?: string[] | null
        }
        Relationships: [
          {
            foreignKeyName: "backup_logs_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "backup_logs_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      backup_unsaved_purchase_products_25dec: {
        Row: {
          organization_id: string | null
          product_id: string
          product_name: string | null
          recycled_at: string | null
        }
        ComputedFields: never
        Insert: {
          organization_id?: string | null
          product_id: string
          product_name?: string | null
          recycled_at?: string | null
        }
        Update: {
          organization_id?: string | null
          product_id?: string
          product_name?: string | null
          recycled_at?: string | null
        }
        Relationships: []
      }
      balance_reconciliation_log: {
        Row: {
          advances_applied: number | null
          balance_adjustments: number | null
          check_date: string
          created_at: string | null
          credit_note_vouchers: number | null
          customer_id: string
          customer_name: string | null
          customer_payment_refunds: number | null
          drift_rpc_vs_invoices: number | null
          has_mistagged_receipts: boolean | null
          has_overpaid_invoices: boolean | null
          has_phantom_advance: boolean | null
          has_sr_invoice_drift: boolean | null
          id: string
          invoice_sum_outstanding: number | null
          notes: string | null
          opening_balance: number | null
          organization_id: string
          pending_sale_returns: number | null
          receipt_payments: number | null
          rpc_outstanding: number
          severity: string | null
          total_invoiced: number | null
          total_sale_return_adjust: number | null
          unused_advances: number | null
        }
        ComputedFields: never
        Insert: {
          advances_applied?: number | null
          balance_adjustments?: number | null
          check_date?: string
          created_at?: string | null
          credit_note_vouchers?: number | null
          customer_id: string
          customer_name?: string | null
          customer_payment_refunds?: number | null
          drift_rpc_vs_invoices?: number | null
          has_mistagged_receipts?: boolean | null
          has_overpaid_invoices?: boolean | null
          has_phantom_advance?: boolean | null
          has_sr_invoice_drift?: boolean | null
          id?: string
          invoice_sum_outstanding?: number | null
          notes?: string | null
          opening_balance?: number | null
          organization_id: string
          pending_sale_returns?: number | null
          receipt_payments?: number | null
          rpc_outstanding?: number
          severity?: string | null
          total_invoiced?: number | null
          total_sale_return_adjust?: number | null
          unused_advances?: number | null
        }
        Update: {
          advances_applied?: number | null
          balance_adjustments?: number | null
          check_date?: string
          created_at?: string | null
          credit_note_vouchers?: number | null
          customer_id?: string
          customer_name?: string | null
          customer_payment_refunds?: number | null
          drift_rpc_vs_invoices?: number | null
          has_mistagged_receipts?: boolean | null
          has_overpaid_invoices?: boolean | null
          has_phantom_advance?: boolean | null
          has_sr_invoice_drift?: boolean | null
          id?: string
          invoice_sum_outstanding?: number | null
          notes?: string | null
          opening_balance?: number | null
          organization_id?: string
          pending_sale_returns?: number | null
          receipt_payments?: number | null
          rpc_outstanding?: number
          severity?: string | null
          total_invoiced?: number | null
          total_sale_return_adjust?: number | null
          unused_advances?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "balance_reconciliation_log_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "balance_reconciliation_log_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "balance_reconciliation_log_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      barcode_label_settings: {
        Row: {
          created_at: string | null
          created_by: string | null
          id: string
          is_default: boolean | null
          organization_id: string
          setting_data: NonNullable<Json>
          setting_name: string
          setting_type: string
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          created_by?: string | null
          id?: string
          is_default?: boolean | null
          organization_id: string
          setting_data?: NonNullable<Json>
          setting_name: string
          setting_type: string
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          created_by?: string | null
          id?: string
          is_default?: boolean | null
          organization_id?: string
          setting_data?: NonNullable<Json>
          setting_name?: string
          setting_type?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "barcode_label_settings_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "barcode_label_settings_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      barcode_letter_series: {
        Row: {
          next_number: number
          organization_id: string
          prefix: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          next_number?: number
          organization_id: string
          prefix: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          next_number?: number
          organization_id?: string
          prefix?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "barcode_letter_series_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "barcode_letter_series_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      barcode_sequence: {
        Row: {
          id: number
          next_barcode: number
          organization_id: string
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          id?: number
          next_barcode?: number
          organization_id: string
          updated_at?: string | null
        }
        Update: {
          id?: number
          next_barcode?: number
          organization_id?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "barcode_sequence_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "barcode_sequence_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      batch_stock: {
        Row: {
          bill_number: string
          created_at: string | null
          id: string
          organization_id: string
          purchase_bill_id: string | null
          purchase_date: string
          quantity: number
          updated_at: string | null
          variant_id: string
        }
        ComputedFields: never
        Insert: {
          bill_number: string
          created_at?: string | null
          id?: string
          organization_id: string
          purchase_bill_id?: string | null
          purchase_date: string
          quantity?: number
          updated_at?: string | null
          variant_id: string
        }
        Update: {
          bill_number?: string
          created_at?: string | null
          id?: string
          organization_id?: string
          purchase_bill_id?: string | null
          purchase_date?: string
          quantity?: number
          updated_at?: string | null
          variant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "batch_stock_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "batch_stock_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "batch_stock_purchase_bill_id_fkey"
            columns: ["purchase_bill_id"]
            isOneToOne: false
            referencedRelation: "purchase_bills"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "batch_stock_purchase_bill_id_fkey"
            columns: ["purchase_bill_id"]
            isOneToOne: false
            referencedRelation: "supplier_bill_payment_voucher_drift"
            referencedColumns: ["bill_id"]
          },
          {
            foreignKeyName: "batch_stock_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      bill_number_sequence: {
        Row: {
          id: number
          month: number
          next_sequence: number
          organization_id: string
          updated_at: string | null
          year: number
        }
        ComputedFields: never
        Insert: {
          id?: number
          month: number
          next_sequence?: number
          organization_id: string
          updated_at?: string | null
          year: number
        }
        Update: {
          id?: number
          month?: number
          next_sequence?: number
          organization_id?: string
          updated_at?: string | null
          year?: number
        }
        Relationships: [
          {
            foreignKeyName: "bill_number_sequence_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bill_number_sequence_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      bill_number_sequences: {
        Row: {
          id: string
          last_number: number
          organization_id: string
          series: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          last_number?: number
          organization_id: string
          series: string
        }
        Update: {
          id?: string
          last_number?: number
          organization_id?: string
          series?: string
        }
        Relationships: [
          {
            foreignKeyName: "bill_number_sequences_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bill_number_sequences_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      brand_markdowns: {
        Row: {
          brand: string
          created_at: string
          id: string
          markdown_percent: number
          organization_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          brand: string
          created_at?: string
          id?: string
          markdown_percent: number
          organization_id: string
          updated_at?: string
        }
        Update: {
          brand?: string
          created_at?: string
          id?: string
          markdown_percent?: number
          organization_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "brand_markdowns_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "brand_markdowns_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      bulk_update_history: {
        Row: {
          config: Json | null
          created_at: string
          created_by: string | null
          filters: Json | null
          id: string
          items_count: number
          items_summary: Json | null
          organization_id: string
          update_type: string
        }
        ComputedFields: never
        Insert: {
          config?: Json | null
          created_at?: string
          created_by?: string | null
          filters?: Json | null
          id?: string
          items_count?: number
          items_summary?: Json | null
          organization_id: string
          update_type: string
        }
        Update: {
          config?: Json | null
          created_at?: string
          created_by?: string | null
          filters?: Json | null
          id?: string
          items_count?: number
          items_summary?: Json | null
          organization_id?: string
          update_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "bulk_update_history_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bulk_update_history_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      bulk_whatsapp_campaigns: {
        Row: {
          completed_at: string | null
          created_at: string
          delivered_count: number
          failed_count: number
          id: string
          media_name: string | null
          media_type: string | null
          media_url: string | null
          message: string
          name: string
          organization_id: string
          read_count: number
          sender_number: string | null
          sent_count: number
          status: string
          status_note: string | null
          total_count: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          created_at?: string
          delivered_count?: number
          failed_count?: number
          id?: string
          media_name?: string | null
          media_type?: string | null
          media_url?: string | null
          message?: string
          name: string
          organization_id: string
          read_count?: number
          sender_number?: string | null
          sent_count?: number
          status?: string
          status_note?: string | null
          total_count?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          completed_at?: string | null
          created_at?: string
          delivered_count?: number
          failed_count?: number
          id?: string
          media_name?: string | null
          media_type?: string | null
          media_url?: string | null
          message?: string
          name?: string
          organization_id?: string
          read_count?: number
          sender_number?: string | null
          sent_count?: number
          status?: string
          status_note?: string | null
          total_count?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "bulk_whatsapp_campaigns_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bulk_whatsapp_campaigns_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      bulk_whatsapp_chats: {
        Row: {
          created_at: string
          id: string
          last_direction: string | null
          last_message_at: string
          last_message_preview: string | null
          name: string | null
          organization_id: string
          phone: string
          tags: string[]
          unread_count: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          last_direction?: string | null
          last_message_at?: string
          last_message_preview?: string | null
          name?: string | null
          organization_id: string
          phone: string
          tags?: string[]
          unread_count?: number
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          last_direction?: string | null
          last_message_at?: string
          last_message_preview?: string | null
          name?: string | null
          organization_id?: string
          phone?: string
          tags?: string[]
          unread_count?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "bulk_whatsapp_chats_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bulk_whatsapp_chats_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      bulk_whatsapp_contact_lists: {
        Row: {
          contact_count: number
          contacts: NonNullable<Json>
          created_at: string
          id: string
          name: string
          organization_id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          contact_count?: number
          contacts?: NonNullable<Json>
          created_at?: string
          id?: string
          name: string
          organization_id: string
          updated_at?: string
          user_id?: string
        }
        Update: {
          contact_count?: number
          contacts?: NonNullable<Json>
          created_at?: string
          id?: string
          name?: string
          organization_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "bulk_whatsapp_contact_lists_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bulk_whatsapp_contact_lists_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      bulk_whatsapp_messages: {
        Row: {
          body: string
          chat_id: string
          created_at: string
          direction: string
          error: string | null
          id: string
          media_type: string | null
          organization_id: string
          sent_by: string | null
          status: string
          user_id: string
          wa_message_id: string | null
        }
        ComputedFields: never
        Insert: {
          body?: string
          chat_id: string
          created_at?: string
          direction: string
          error?: string | null
          id?: string
          media_type?: string | null
          organization_id: string
          sent_by?: string | null
          status?: string
          user_id: string
          wa_message_id?: string | null
        }
        Update: {
          body?: string
          chat_id?: string
          created_at?: string
          direction?: string
          error?: string | null
          id?: string
          media_type?: string | null
          organization_id?: string
          sent_by?: string | null
          status?: string
          user_id?: string
          wa_message_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "bulk_whatsapp_messages_chat_id_fkey"
            columns: ["chat_id"]
            isOneToOne: false
            referencedRelation: "bulk_whatsapp_chats"
            referencedColumns: ["id"]
          },
        ]
      }
      bulk_whatsapp_optouts: {
        Row: {
          created_at: string
          organization_id: string
          phone: string
          source: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          organization_id: string
          phone: string
          source?: string
        }
        Update: {
          created_at?: string
          organization_id?: string
          phone?: string
          source?: string
        }
        Relationships: [
          {
            foreignKeyName: "bulk_whatsapp_optouts_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bulk_whatsapp_optouts_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      bulk_whatsapp_recipients: {
        Row: {
          attempts: number
          campaign_id: string
          claimed_at: string | null
          delivered_at: string | null
          error: string | null
          id: string
          name: string | null
          organization_id: string
          phone: string
          position: number
          read_at: string | null
          sent_at: string | null
          status: string
          wa_message_id: string | null
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          campaign_id: string
          claimed_at?: string | null
          delivered_at?: string | null
          error?: string | null
          id?: string
          name?: string | null
          organization_id: string
          phone: string
          position: number
          read_at?: string | null
          sent_at?: string | null
          status?: string
          wa_message_id?: string | null
        }
        Update: {
          attempts?: number
          campaign_id?: string
          claimed_at?: string | null
          delivered_at?: string | null
          error?: string | null
          id?: string
          name?: string | null
          organization_id?: string
          phone?: string
          position?: number
          read_at?: string | null
          sent_at?: string | null
          status?: string
          wa_message_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "bulk_whatsapp_recipients_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "bulk_whatsapp_campaigns"
            referencedColumns: ["id"]
          },
        ]
      }
      bulk_whatsapp_templates: {
        Row: {
          created_at: string
          id: string
          media_name: string | null
          media_type: string | null
          media_url: string | null
          message: string
          name: string
          organization_id: string
          user_id: string
          video_quality: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          media_name?: string | null
          media_type?: string | null
          media_url?: string | null
          message?: string
          name: string
          organization_id: string
          user_id?: string
          video_quality?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          media_name?: string | null
          media_type?: string | null
          media_url?: string | null
          message?: string
          name?: string
          organization_id?: string
          user_id?: string
          video_quality?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "bulk_whatsapp_templates_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bulk_whatsapp_templates_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      category_quantity_tier_pricing: {
        Row: {
          category: string
          created_at: string
          id: string
          is_active: boolean
          organization_id: string
          scheme_id: string | null
          single_unit_price: number
          tier_qty: number
          tier_total_price: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          category: string
          created_at?: string
          id?: string
          is_active?: boolean
          organization_id: string
          scheme_id?: string | null
          single_unit_price: number
          tier_qty: number
          tier_total_price: number
          updated_at?: string
        }
        Update: {
          category?: string
          created_at?: string
          id?: string
          is_active?: boolean
          organization_id?: string
          scheme_id?: string | null
          single_unit_price?: number
          tier_qty?: number
          tier_total_price?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "category_quantity_tier_pricing_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "category_quantity_tier_pricing_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "category_quantity_tier_pricing_scheme_id_fkey"
            columns: ["scheme_id"]
            isOneToOne: false
            referencedRelation: "discount_schemes"
            referencedColumns: ["id"]
          },
        ]
      }
      chart_of_accounts: {
        Row: {
          account_code: string
          account_group: string | null
          account_name: string
          account_type: string
          created_at: string
          id: string
          is_system_account: boolean
          organization_id: string
          parent_account_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          account_code: string
          account_group?: string | null
          account_name: string
          account_type: string
          created_at?: string
          id?: string
          is_system_account?: boolean
          organization_id: string
          parent_account_id?: string | null
          updated_at?: string
        }
        Update: {
          account_code?: string
          account_group?: string | null
          account_name?: string
          account_type?: string
          created_at?: string
          id?: string
          is_system_account?: boolean
          organization_id?: string
          parent_account_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "chart_of_accounts_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chart_of_accounts_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "chart_of_accounts_parent_account_id_fkey"
            columns: ["parent_account_id"]
            isOneToOne: false
            referencedRelation: "chart_of_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      cheque_formats: {
        Row: {
          account_number: string | null
          amount_left_mm: number
          amount_top_mm: number
          bank_name: string
          cheque_height_mm: number
          cheque_width_mm: number
          created_at: string | null
          date_format: string
          date_left_mm: number
          date_spacing_mm: number
          date_top_mm: number
          font_size_pt: number
          id: string
          is_default: boolean
          name_left_mm: number
          name_top_mm: number
          name_width_mm: number
          organization_id: string
          show_ac_payee: boolean
          updated_at: string | null
          words_left_mm: number
          words_line2_offset_mm: number
          words_top_mm: number
        }
        ComputedFields: never
        Insert: {
          account_number?: string | null
          amount_left_mm?: number
          amount_top_mm?: number
          bank_name: string
          cheque_height_mm?: number
          cheque_width_mm?: number
          created_at?: string | null
          date_format?: string
          date_left_mm?: number
          date_spacing_mm?: number
          date_top_mm?: number
          font_size_pt?: number
          id?: string
          is_default?: boolean
          name_left_mm?: number
          name_top_mm?: number
          name_width_mm?: number
          organization_id: string
          show_ac_payee?: boolean
          updated_at?: string | null
          words_left_mm?: number
          words_line2_offset_mm?: number
          words_top_mm?: number
        }
        Update: {
          account_number?: string | null
          amount_left_mm?: number
          amount_top_mm?: number
          bank_name?: string
          cheque_height_mm?: number
          cheque_width_mm?: number
          created_at?: string | null
          date_format?: string
          date_left_mm?: number
          date_spacing_mm?: number
          date_top_mm?: number
          font_size_pt?: number
          id?: string
          is_default?: boolean
          name_left_mm?: number
          name_top_mm?: number
          name_width_mm?: number
          organization_id?: string
          show_ac_payee?: boolean
          updated_at?: string | null
          words_left_mm?: number
          words_line2_offset_mm?: number
          words_top_mm?: number
        }
        Relationships: [
          {
            foreignKeyName: "cheque_formats_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cheque_formats_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      commission_rules: {
        Row: {
          commission_percent: number
          created_at: string | null
          employee_id: string
          employee_name: string
          id: string
          is_active: boolean | null
          notes: string | null
          organization_id: string
          rule_type: string
          rule_value: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          commission_percent?: number
          created_at?: string | null
          employee_id: string
          employee_name: string
          id?: string
          is_active?: boolean | null
          notes?: string | null
          organization_id: string
          rule_type?: string
          rule_value?: string | null
          updated_at?: string | null
        }
        Update: {
          commission_percent?: number
          created_at?: string | null
          employee_id?: string
          employee_name?: string
          id?: string
          is_active?: boolean | null
          notes?: string | null
          organization_id?: string
          rule_type?: string
          rule_value?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "commission_rules_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commission_rules_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commission_rules_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      credit_notes: {
        Row: {
          created_at: string | null
          created_by: string | null
          credit_amount: number
          credit_note_number: string
          customer_id: string | null
          customer_name: string
          customer_phone: string | null
          deleted_at: string | null
          deleted_by: string | null
          expiry_date: string | null
          id: string
          issue_date: string | null
          notes: string | null
          organization_id: string
          sale_id: string | null
          status: string
          updated_at: string | null
          used_amount: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          created_by?: string | null
          credit_amount?: number
          credit_note_number: string
          customer_id?: string | null
          customer_name: string
          customer_phone?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          expiry_date?: string | null
          id?: string
          issue_date?: string | null
          notes?: string | null
          organization_id: string
          sale_id?: string | null
          status?: string
          updated_at?: string | null
          used_amount?: number
        }
        Update: {
          created_at?: string | null
          created_by?: string | null
          credit_amount?: number
          credit_note_number?: string
          customer_id?: string | null
          customer_name?: string
          customer_phone?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          expiry_date?: string | null
          id?: string
          issue_date?: string | null
          notes?: string | null
          organization_id?: string
          sale_id?: string | null
          status?: string
          updated_at?: string | null
          used_amount?: number
        }
        Relationships: [
          {
            foreignKeyName: "credit_notes_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "credit_notes_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "credit_notes_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "credit_notes_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "credit_notes_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales_with_customer"
            referencedColumns: ["id"]
          },
        ]
      }
      credit_repair_log_20260713: {
        Row: {
          captured_at: string | null
          credit_applied_before: number | null
          customer_id: string | null
          customer_name: string | null
          net_amount: number | null
          organization_id: string | null
          paid_amount_before: number | null
          pattern: string | null
          payment_status_before: string | null
          sale_id: string | null
          sale_number: string | null
          sale_return_adjust_before: number | null
        }
        ComputedFields: never
        Insert: {
          captured_at?: string | null
          credit_applied_before?: number | null
          customer_id?: string | null
          customer_name?: string | null
          net_amount?: number | null
          organization_id?: string | null
          paid_amount_before?: number | null
          pattern?: string | null
          payment_status_before?: string | null
          sale_id?: string | null
          sale_number?: string | null
          sale_return_adjust_before?: number | null
        }
        Update: {
          captured_at?: string | null
          credit_applied_before?: number | null
          customer_id?: string | null
          customer_name?: string | null
          net_amount?: number | null
          organization_id?: string | null
          paid_amount_before?: number | null
          pattern?: string | null
          payment_status_before?: string | null
          sale_id?: string | null
          sale_number?: string | null
          sale_return_adjust_before?: number | null
        }
        Relationships: []
      }
      customer_advances: {
        Row: {
          advance_date: string
          advance_number: string
          amount: number
          cheque_number: string | null
          created_at: string | null
          created_by: string | null
          customer_id: string
          description: string | null
          id: string
          is_gift_voucher: boolean
          manual_used_amount: number
          organization_id: string
          payment_method: string | null
          status: string | null
          transaction_id: string | null
          used_amount: number
          voucher_code: string | null
          voucher_expires_on: string | null
          voucher_from: string | null
        }
        ComputedFields: never
        Insert: {
          advance_date?: string
          advance_number: string
          amount?: number
          cheque_number?: string | null
          created_at?: string | null
          created_by?: string | null
          customer_id: string
          description?: string | null
          id?: string
          is_gift_voucher?: boolean
          manual_used_amount?: number
          organization_id: string
          payment_method?: string | null
          status?: string | null
          transaction_id?: string | null
          used_amount?: number
          voucher_code?: string | null
          voucher_expires_on?: string | null
          voucher_from?: string | null
        }
        Update: {
          advance_date?: string
          advance_number?: string
          amount?: number
          cheque_number?: string | null
          created_at?: string | null
          created_by?: string | null
          customer_id?: string
          description?: string | null
          id?: string
          is_gift_voucher?: boolean
          manual_used_amount?: number
          organization_id?: string
          payment_method?: string | null
          status?: string | null
          transaction_id?: string | null
          used_amount?: number
          voucher_code?: string | null
          voucher_expires_on?: string | null
          voucher_from?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "customer_advances_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_advances_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_advances_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      customer_app_login_attempts: {
        Row: {
          created_at: string
          id: number
          ip: string
          organization_id: string
          phone_last10: string
          success: boolean
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: never
          ip: string
          organization_id: string
          phone_last10: string
          success?: boolean
        }
        Update: {
          created_at?: string
          id?: never
          ip?: string
          organization_id?: string
          phone_last10?: string
          success?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "customer_app_login_attempts_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_app_login_attempts_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      customer_balance_adjustments: {
        Row: {
          adjustment_date: string
          advance_difference: number
          created_at: string
          created_by: string | null
          customer_id: string
          id: string
          materialized_at: string | null
          materialized_by: string | null
          materialized_voucher_ids: string[] | null
          new_advance: number
          new_outstanding: number
          organization_id: string
          outstanding_difference: number
          previous_advance: number
          previous_outstanding: number
          reason: string
        }
        ComputedFields: never
        Insert: {
          adjustment_date?: string
          advance_difference?: number
          created_at?: string
          created_by?: string | null
          customer_id: string
          id?: string
          materialized_at?: string | null
          materialized_by?: string | null
          materialized_voucher_ids?: string[] | null
          new_advance?: number
          new_outstanding?: number
          organization_id: string
          outstanding_difference?: number
          previous_advance?: number
          previous_outstanding?: number
          reason: string
        }
        Update: {
          adjustment_date?: string
          advance_difference?: number
          created_at?: string
          created_by?: string | null
          customer_id?: string
          id?: string
          materialized_at?: string | null
          materialized_by?: string | null
          materialized_voucher_ids?: string[] | null
          new_advance?: number
          new_outstanding?: number
          organization_id?: string
          outstanding_difference?: number
          previous_advance?: number
          previous_outstanding?: number
          reason?: string
        }
        Relationships: [
          {
            foreignKeyName: "customer_balance_adjustments_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_balance_adjustments_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_balance_adjustments_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      customer_brand_discounts: {
        Row: {
          brand: string
          created_at: string | null
          customer_id: string
          discount_percent: number
          id: string
          organization_id: string
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          brand: string
          created_at?: string | null
          customer_id: string
          discount_percent?: number
          id?: string
          organization_id: string
          updated_at?: string | null
        }
        Update: {
          brand?: string
          created_at?: string | null
          customer_id?: string
          discount_percent?: number
          id?: string
          organization_id?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "customer_brand_discounts_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_brand_discounts_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_brand_discounts_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      customer_feedback: {
        Row: {
          comment: string | null
          created_at: string
          id: string
          organization_id: string
          rating: number
          sale_id: string
          salesman: string | null
          source: string
          tags: string[]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          comment?: string | null
          created_at?: string
          id?: string
          organization_id: string
          rating: number
          sale_id: string
          salesman?: string | null
          source: string
          tags?: string[]
          updated_at?: string
        }
        Update: {
          comment?: string | null
          created_at?: string
          id?: string
          organization_id?: string
          rating?: number
          sale_id?: string
          salesman?: string | null
          source?: string
          tags?: string[]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "customer_feedback_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_feedback_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "customer_feedback_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: true
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_feedback_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: true
            referencedRelation: "sales_with_customer"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_ledger_entries: {
        Row: {
          created_at: string | null
          created_by: string | null
          credit: number | null
          customer_id: string
          debit: number | null
          id: string
          organization_id: string
          particulars: string | null
          transaction_date: string | null
          voucher_no: string | null
          voucher_type: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          created_by?: string | null
          credit?: number | null
          customer_id: string
          debit?: number | null
          id?: string
          organization_id: string
          particulars?: string | null
          transaction_date?: string | null
          voucher_no?: string | null
          voucher_type: string
        }
        Update: {
          created_at?: string | null
          created_by?: string | null
          credit?: number | null
          customer_id?: string
          debit?: number | null
          id?: string
          organization_id?: string
          particulars?: string | null
          transaction_date?: string | null
          voucher_no?: string | null
          voucher_type?: string
        }
        Relationships: []
      }
      customer_links: {
        Row: {
          created_at: string
          customer_phone_last10: string
          engage_expires_at: string
          id: string
          invoice_expires_at: string
          kind: string
          organization_id: string
          revoked_at: string | null
          sale_id: string | null
          token_hash: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          customer_phone_last10: string
          engage_expires_at: string
          id?: string
          invoice_expires_at: string
          kind: string
          organization_id: string
          revoked_at?: string | null
          sale_id?: string | null
          token_hash: string
        }
        Update: {
          created_at?: string
          customer_phone_last10?: string
          engage_expires_at?: string
          id?: string
          invoice_expires_at?: string
          kind?: string
          organization_id?: string
          revoked_at?: string | null
          sale_id?: string | null
          token_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "customer_links_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_links_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "customer_links_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_links_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales_with_customer"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_page_events: {
        Row: {
          created_at: string
          event: string
          id: string
          link_id: string | null
          organization_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          event: string
          id?: string
          link_id?: string | null
          organization_id: string
        }
        Update: {
          created_at?: string
          event?: string
          id?: string
          link_id?: string | null
          organization_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "customer_page_events_link_id_fkey"
            columns: ["link_id"]
            isOneToOne: false
            referencedRelation: "customer_links"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_page_events_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_page_events_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      customer_page_settings: {
        Row: {
          add_link_to_whatsapp: boolean
          created_at: string
          enabled: boolean
          organization_id: string
          print_qr_on_bill: boolean
          push_enabled: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          add_link_to_whatsapp?: boolean
          created_at?: string
          enabled?: boolean
          organization_id: string
          print_qr_on_bill?: boolean
          push_enabled?: boolean
          updated_at?: string
        }
        Update: {
          add_link_to_whatsapp?: boolean
          created_at?: string
          enabled?: boolean
          organization_id?: string
          print_qr_on_bill?: boolean
          push_enabled?: boolean
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "customer_page_settings_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_page_settings_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      customer_points_history: {
        Row: {
          created_at: string | null
          created_by: string | null
          customer_id: string
          description: string | null
          id: string
          invoice_amount: number | null
          organization_id: string
          points: number
          sale_id: string | null
          transaction_type: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          created_by?: string | null
          customer_id: string
          description?: string | null
          id?: string
          invoice_amount?: number | null
          organization_id: string
          points?: number
          sale_id?: string | null
          transaction_type: string
        }
        Update: {
          created_at?: string | null
          created_by?: string | null
          customer_id?: string
          description?: string | null
          id?: string
          invoice_amount?: number | null
          organization_id?: string
          points?: number
          sale_id?: string | null
          transaction_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "customer_points_history_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_points_history_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_points_history_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "customer_points_history_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_points_history_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales_with_customer"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_product_prices: {
        Row: {
          created_at: string
          customer_id: string
          id: string
          last_mrp: number
          last_order_id: string | null
          last_sale_date: string
          last_sale_id: string | null
          last_sale_price: number
          organization_id: string
          updated_at: string
          variant_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          customer_id: string
          id?: string
          last_mrp: number
          last_order_id?: string | null
          last_sale_date?: string
          last_sale_id?: string | null
          last_sale_price: number
          organization_id: string
          updated_at?: string
          variant_id: string
        }
        Update: {
          created_at?: string
          customer_id?: string
          id?: string
          last_mrp?: number
          last_order_id?: string | null
          last_sale_date?: string
          last_sale_id?: string | null
          last_sale_price?: number
          organization_id?: string
          updated_at?: string
          variant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "customer_product_prices_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_product_prices_last_order_id_fkey"
            columns: ["last_order_id"]
            isOneToOne: false
            referencedRelation: "sale_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_product_prices_last_sale_id_fkey"
            columns: ["last_sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_product_prices_last_sale_id_fkey"
            columns: ["last_sale_id"]
            isOneToOne: false
            referencedRelation: "sales_with_customer"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_product_prices_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_product_prices_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "customer_product_prices_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      customers: {
        Row: {
          address: string | null
          anniversary: string | null
          birthday: string | null
          contact_person: string | null
          country: string | null
          created_at: string | null
          credit_days: number | null
          credit_limit: number | null
          customer_group: string | null
          customer_name: string
          deleted_at: string | null
          deleted_by: string | null
          discount_percent: number | null
          email: string | null
          fssai_number: string | null
          gst_number: string | null
          id: string
          opening_balance: number | null
          organization_id: string
          pan_number: string | null
          phone: string | null
          pincode: string | null
          points_balance: number | null
          points_redeemed: number | null
          portal_enabled: boolean | null
          portal_last_login: string | null
          portal_otp: string | null
          portal_otp_expires_at: string | null
          portal_price_type: string | null
          print_address: string | null
          print_country: string | null
          print_name: string | null
          print_pincode: string | null
          print_place: string | null
          print_state: string | null
          salesman_employee_id: string | null
          shipping_addresses: NonNullable<Json>
          state: string | null
          total_points_earned: number | null
          transport_details: string | null
          transporter_id: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          anniversary?: string | null
          birthday?: string | null
          contact_person?: string | null
          country?: string | null
          created_at?: string | null
          credit_days?: number | null
          credit_limit?: number | null
          customer_group?: string | null
          customer_name: string
          deleted_at?: string | null
          deleted_by?: string | null
          discount_percent?: number | null
          email?: string | null
          fssai_number?: string | null
          gst_number?: string | null
          id?: string
          opening_balance?: number | null
          organization_id: string
          pan_number?: string | null
          phone?: string | null
          pincode?: string | null
          points_balance?: number | null
          points_redeemed?: number | null
          portal_enabled?: boolean | null
          portal_last_login?: string | null
          portal_otp?: string | null
          portal_otp_expires_at?: string | null
          portal_price_type?: string | null
          print_address?: string | null
          print_country?: string | null
          print_name?: string | null
          print_pincode?: string | null
          print_place?: string | null
          print_state?: string | null
          salesman_employee_id?: string | null
          shipping_addresses?: NonNullable<Json>
          state?: string | null
          total_points_earned?: number | null
          transport_details?: string | null
          transporter_id?: string | null
          updated_at?: string | null
        }
        Update: {
          address?: string | null
          anniversary?: string | null
          birthday?: string | null
          contact_person?: string | null
          country?: string | null
          created_at?: string | null
          credit_days?: number | null
          credit_limit?: number | null
          customer_group?: string | null
          customer_name?: string
          deleted_at?: string | null
          deleted_by?: string | null
          discount_percent?: number | null
          email?: string | null
          fssai_number?: string | null
          gst_number?: string | null
          id?: string
          opening_balance?: number | null
          organization_id?: string
          pan_number?: string | null
          phone?: string | null
          pincode?: string | null
          points_balance?: number | null
          points_redeemed?: number | null
          portal_enabled?: boolean | null
          portal_last_login?: string | null
          portal_otp?: string | null
          portal_otp_expires_at?: string | null
          portal_price_type?: string | null
          print_address?: string | null
          print_country?: string | null
          print_name?: string | null
          print_pincode?: string | null
          print_place?: string | null
          print_state?: string | null
          salesman_employee_id?: string | null
          shipping_addresses?: NonNullable<Json>
          state?: string | null
          total_points_earned?: number | null
          transport_details?: string | null
          transporter_id?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "customers_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customers_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "customers_salesman_employee_id_fkey"
            columns: ["salesman_employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customers_transporter_id_fkey"
            columns: ["transporter_id"]
            isOneToOne: false
            referencedRelation: "transporters"
            referencedColumns: ["id"]
          },
        ]
      }
      daily_salesman_incentive_bill_slabs: {
        Row: {
          created_at: string
          id: string
          incentive_amount: number
          min_bill_amount: number
          organization_id: string
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          incentive_amount: number
          min_bill_amount: number
          organization_id: string
          sort_order?: number
        }
        Update: {
          created_at?: string
          id?: string
          incentive_amount?: number
          min_bill_amount?: number
          organization_id?: string
          sort_order?: number
        }
        Relationships: [
          {
            foreignKeyName: "daily_salesman_incentive_bill_slabs_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "daily_salesman_incentive_bill_slabs_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      daily_salesman_incentive_brackets: {
        Row: {
          created_at: string
          id: string
          incentive_amount: number
          max_net_amount: number | null
          min_net_amount: number
          organization_id: string
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          incentive_amount: number
          max_net_amount?: number | null
          min_net_amount?: number
          organization_id: string
          sort_order?: number
        }
        Update: {
          created_at?: string
          id?: string
          incentive_amount?: number
          max_net_amount?: number | null
          min_net_amount?: number
          organization_id?: string
          sort_order?: number
        }
        Relationships: [
          {
            foreignKeyName: "daily_salesman_incentive_brackets_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "daily_salesman_incentive_brackets_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      daily_salesman_incentive_configs: {
        Row: {
          created_at: string
          is_enabled: boolean
          organization_id: string
          qty_threshold: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          is_enabled?: boolean
          organization_id: string
          qty_threshold?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          is_enabled?: boolean
          organization_id?: string
          qty_threshold?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "daily_salesman_incentive_configs_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "daily_salesman_incentive_configs_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      daily_salesman_incentive_days: {
        Row: {
          computed_at: string
          created_at: string
          employee_id: string | null
          employee_name: string
          id: string
          incentive_amount: number
          incentive_date: string
          is_eligible: boolean
          is_locked: boolean
          organization_id: string
          total_net_amount: number
          total_qty: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          computed_at?: string
          created_at?: string
          employee_id?: string | null
          employee_name: string
          id?: string
          incentive_amount?: number
          incentive_date: string
          is_eligible?: boolean
          is_locked?: boolean
          organization_id: string
          total_net_amount?: number
          total_qty?: number
          updated_at?: string
        }
        Update: {
          computed_at?: string
          created_at?: string
          employee_id?: string | null
          employee_name?: string
          id?: string
          incentive_amount?: number
          incentive_date?: string
          is_eligible?: boolean
          is_locked?: boolean
          organization_id?: string
          total_net_amount?: number
          total_qty?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "daily_salesman_incentive_days_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "daily_salesman_incentive_days_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "daily_salesman_incentive_days_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      daily_tally_snapshot: {
        Row: {
          created_at: string | null
          created_by: string | null
          denomination_data: Json | null
          deposit_to_bank: number | null
          difference_amount: number | null
          expected_cash: number | null
          handover_to_owner: number | null
          id: string
          leave_in_drawer: number | null
          notes: string | null
          opening_cash: number | null
          organization_id: string
          physical_cash: number | null
          tally_date: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          created_by?: string | null
          denomination_data?: Json | null
          deposit_to_bank?: number | null
          difference_amount?: number | null
          expected_cash?: number | null
          handover_to_owner?: number | null
          id?: string
          leave_in_drawer?: number | null
          notes?: string | null
          opening_cash?: number | null
          organization_id: string
          physical_cash?: number | null
          tally_date: string
        }
        Update: {
          created_at?: string | null
          created_by?: string | null
          denomination_data?: Json | null
          deposit_to_bank?: number | null
          difference_amount?: number | null
          expected_cash?: number | null
          handover_to_owner?: number | null
          id?: string
          leave_in_drawer?: number | null
          notes?: string | null
          opening_cash?: number | null
          organization_id?: string
          physical_cash?: number | null
          tally_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "daily_tally_snapshot_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "daily_tally_snapshot_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      dc_sale_transfers: {
        Row: {
          challan_id: string | null
          created_by: string | null
          id: string
          organization_id: string
          sale_id: string | null
          sale_item_id: string | null
          transferred_at: string | null
        }
        ComputedFields: never
        Insert: {
          challan_id?: string | null
          created_by?: string | null
          id?: string
          organization_id: string
          sale_id?: string | null
          sale_item_id?: string | null
          transferred_at?: string | null
        }
        Update: {
          challan_id?: string | null
          created_by?: string | null
          id?: string
          organization_id?: string
          sale_id?: string | null
          sale_item_id?: string | null
          transferred_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "dc_sale_transfers_challan_id_fkey"
            columns: ["challan_id"]
            isOneToOne: false
            referencedRelation: "delivery_challans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dc_sale_transfers_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dc_sale_transfers_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "dc_sale_transfers_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dc_sale_transfers_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales_with_customer"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dc_sale_transfers_sale_item_id_fkey"
            columns: ["sale_item_id"]
            isOneToOne: false
            referencedRelation: "sale_items"
            referencedColumns: ["id"]
          },
        ]
      }
      delivery_challan_items: {
        Row: {
          barcode: string | null
          challan_id: string
          color: string | null
          created_at: string
          deleted_at: string | null
          deleted_by: string | null
          discount_percent: number
          hsn_code: string | null
          id: string
          line_total: number
          mrp: number
          product_id: string
          product_name: string
          quantity: number
          size: string
          unit_price: number
          variant_id: string
        }
        ComputedFields: never
        Insert: {
          barcode?: string | null
          challan_id: string
          color?: string | null
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          discount_percent?: number
          hsn_code?: string | null
          id?: string
          line_total?: number
          mrp?: number
          product_id: string
          product_name: string
          quantity?: number
          size: string
          unit_price?: number
          variant_id: string
        }
        Update: {
          barcode?: string | null
          challan_id?: string
          color?: string | null
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          discount_percent?: number
          hsn_code?: string | null
          id?: string
          line_total?: number
          mrp?: number
          product_id?: string
          product_name?: string
          quantity?: number
          size?: string
          unit_price?: number
          variant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "delivery_challan_items_challan_id_fkey"
            columns: ["challan_id"]
            isOneToOne: false
            referencedRelation: "delivery_challans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "delivery_challan_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "delivery_challan_items_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      delivery_challans: {
        Row: {
          challan_date: string
          challan_number: string
          challan_type: string | null
          converted_to_invoice_id: string | null
          created_at: string
          created_by: string | null
          customer_address: string | null
          customer_email: string | null
          customer_id: string | null
          customer_name: string
          customer_phone: string | null
          deleted_at: string | null
          deleted_by: string | null
          discount_amount: number
          flat_discount_amount: number
          flat_discount_percent: number
          gross_amount: number
          id: string
          net_amount: number
          notes: string | null
          organization_id: string
          round_off: number
          sale_order_id: string | null
          salesman: string | null
          shipping_address: string | null
          status: string
          terms_conditions: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          challan_date?: string
          challan_number: string
          challan_type?: string | null
          converted_to_invoice_id?: string | null
          created_at?: string
          created_by?: string | null
          customer_address?: string | null
          customer_email?: string | null
          customer_id?: string | null
          customer_name?: string
          customer_phone?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          discount_amount?: number
          flat_discount_amount?: number
          flat_discount_percent?: number
          gross_amount?: number
          id?: string
          net_amount?: number
          notes?: string | null
          organization_id: string
          round_off?: number
          sale_order_id?: string | null
          salesman?: string | null
          shipping_address?: string | null
          status?: string
          terms_conditions?: string | null
          updated_at?: string
        }
        Update: {
          challan_date?: string
          challan_number?: string
          challan_type?: string | null
          converted_to_invoice_id?: string | null
          created_at?: string
          created_by?: string | null
          customer_address?: string | null
          customer_email?: string | null
          customer_id?: string | null
          customer_name?: string
          customer_phone?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          discount_amount?: number
          flat_discount_amount?: number
          flat_discount_percent?: number
          gross_amount?: number
          id?: string
          net_amount?: number
          notes?: string | null
          organization_id?: string
          round_off?: number
          sale_order_id?: string | null
          salesman?: string | null
          shipping_address?: string | null
          status?: string
          terms_conditions?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "delivery_challans_converted_to_invoice_id_fkey"
            columns: ["converted_to_invoice_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "delivery_challans_converted_to_invoice_id_fkey"
            columns: ["converted_to_invoice_id"]
            isOneToOne: false
            referencedRelation: "sales_with_customer"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "delivery_challans_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "delivery_challans_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "delivery_challans_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "delivery_challans_sale_order_id_fkey"
            columns: ["sale_order_id"]
            isOneToOne: false
            referencedRelation: "sale_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      delivery_tracking: {
        Row: {
          created_at: string | null
          created_by: string | null
          id: string
          narration: string | null
          organization_id: string
          sale_id: string
          status: string
          status_date: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          created_by?: string | null
          id?: string
          narration?: string | null
          organization_id: string
          sale_id: string
          status: string
          status_date?: string
        }
        Update: {
          created_at?: string | null
          created_by?: string | null
          id?: string
          narration?: string | null
          organization_id?: string
          sale_id?: string
          status?: string
          status_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "delivery_tracking_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "delivery_tracking_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "delivery_tracking_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "delivery_tracking_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales_with_customer"
            referencedColumns: ["id"]
          },
        ]
      }
      discount_scheme_rule_history: {
        Row: {
          action: string
          category: string | null
          changed_by: string | null
          created_at: string
          id: string
          organization_id: string
          rule_id: string | null
          scheme_id: string | null
          snapshot: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          action: string
          category?: string | null
          changed_by?: string | null
          created_at?: string
          id?: string
          organization_id: string
          rule_id?: string | null
          scheme_id?: string | null
          snapshot?: NonNullable<Json>
        }
        Update: {
          action?: string
          category?: string | null
          changed_by?: string | null
          created_at?: string
          id?: string
          organization_id?: string
          rule_id?: string | null
          scheme_id?: string | null
          snapshot?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "discount_scheme_rule_history_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "discount_scheme_rule_history_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "discount_scheme_rule_history_scheme_id_fkey"
            columns: ["scheme_id"]
            isOneToOne: false
            referencedRelation: "discount_schemes"
            referencedColumns: ["id"]
          },
        ]
      }
      discount_schemes: {
        Row: {
          created_at: string
          description: string | null
          id: string
          is_active: boolean
          is_default: boolean
          name: string
          organization_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          is_default?: boolean
          name: string
          organization_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          is_default?: boolean
          name?: string
          organization_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "discount_schemes_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "discount_schemes_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      drafts: {
        Row: {
          created_at: string
          created_by: string | null
          draft_data: NonNullable<Json>
          draft_type: string
          id: string
          organization_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          draft_data?: NonNullable<Json>
          draft_type: string
          id?: string
          organization_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          draft_data?: NonNullable<Json>
          draft_type?: string
          id?: string
          organization_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "drafts_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "drafts_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      drift_detection_runs: {
        Row: {
          critical_count: number
          drifts_found: number
          duration_ms: number | null
          error: string | null
          id: string
          organization_id: string | null
          orgs_scanned: number
          run_at: string
        }
        ComputedFields: never
        Insert: {
          critical_count?: number
          drifts_found?: number
          duration_ms?: number | null
          error?: string | null
          id?: string
          organization_id?: string | null
          orgs_scanned?: number
          run_at?: string
        }
        Update: {
          critical_count?: number
          drifts_found?: number
          duration_ms?: number | null
          error?: string | null
          id?: string
          organization_id?: string | null
          orgs_scanned?: number
          run_at?: string
        }
        Relationships: []
      }
      ella_noor_cn_false_positive_restore_20260822_snapshot: {
        Row: {
          captured_at: string
          payload: NonNullable<Json>
          row_id: string
          snapshot_kind: string
        }
        ComputedFields: never
        Insert: {
          captured_at?: string
          payload: NonNullable<Json>
          row_id: string
          snapshot_kind: string
        }
        Update: {
          captured_at?: string
          payload?: NonNullable<Json>
          row_id?: string
          snapshot_kind?: string
        }
        Relationships: []
      }
      employees: {
        Row: {
          address: string | null
          commission_percent: number
          created_at: string | null
          deleted_at: string | null
          deleted_by: string | null
          designation: string | null
          dispatch_app_access: boolean
          dispatch_app_only: boolean
          email: string | null
          employee_name: string
          field_purchase_access: boolean
          field_sales_access: boolean | null
          field_sales_all_customers: boolean
          field_sales_max_devices: number
          id: string
          joining_date: string | null
          leads_app_access: boolean
          leads_app_max_discount: number | null
          leads_app_only: boolean
          leads_app_see_all: boolean
          mfg_app_access: boolean
          mfg_processes: NonNullable<Json>
          organization_id: string
          phone: string | null
          status: string | null
          updated_at: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          commission_percent?: number
          created_at?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          designation?: string | null
          dispatch_app_access?: boolean
          dispatch_app_only?: boolean
          email?: string | null
          employee_name: string
          field_purchase_access?: boolean
          field_sales_access?: boolean | null
          field_sales_all_customers?: boolean
          field_sales_max_devices?: number
          id?: string
          joining_date?: string | null
          leads_app_access?: boolean
          leads_app_max_discount?: number | null
          leads_app_only?: boolean
          leads_app_see_all?: boolean
          mfg_app_access?: boolean
          mfg_processes?: NonNullable<Json>
          organization_id: string
          phone?: string | null
          status?: string | null
          updated_at?: string | null
          user_id?: string | null
        }
        Update: {
          address?: string | null
          commission_percent?: number
          created_at?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          designation?: string | null
          dispatch_app_access?: boolean
          dispatch_app_only?: boolean
          email?: string | null
          employee_name?: string
          field_purchase_access?: boolean
          field_sales_access?: boolean | null
          field_sales_all_customers?: boolean
          field_sales_max_devices?: number
          id?: string
          joining_date?: string | null
          leads_app_access?: boolean
          leads_app_max_discount?: number | null
          leads_app_only?: boolean
          leads_app_see_all?: boolean
          mfg_app_access?: boolean
          mfg_processes?: NonNullable<Json>
          organization_id?: string
          phone?: string | null
          status?: string | null
          updated_at?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "employees_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "employees_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      eway_bills: {
        Row: {
          challan_id: string | null
          created_at: string
          created_by: string | null
          distance_km: number | null
          doc_date: string | null
          doc_no: string | null
          doc_type: string
          ewb_date: string | null
          ewb_no: string
          generated_via: string
          godown_move_id: string | null
          id: string
          irn: string | null
          organization_id: string
          purchase_return_id: string | null
          sale_id: string | null
          status: string
          sub_supply_desc: string | null
          sub_supply_type: string | null
          test_mode: boolean
          to_pin: string | null
          to_place: string | null
          to_state_code: string | null
          trans_doc_date: string | null
          trans_doc_no: string | null
          trans_mode: string | null
          transporter_id: string | null
          transporter_name: string | null
          updated_at: string
          valid_till: string | null
          vehicle_no: string | null
          vehicle_type: string | null
        }
        ComputedFields: never
        Insert: {
          challan_id?: string | null
          created_at?: string
          created_by?: string | null
          distance_km?: number | null
          doc_date?: string | null
          doc_no?: string | null
          doc_type?: string
          ewb_date?: string | null
          ewb_no: string
          generated_via?: string
          godown_move_id?: string | null
          id?: string
          irn?: string | null
          organization_id: string
          purchase_return_id?: string | null
          sale_id?: string | null
          status?: string
          sub_supply_desc?: string | null
          sub_supply_type?: string | null
          test_mode?: boolean
          to_pin?: string | null
          to_place?: string | null
          to_state_code?: string | null
          trans_doc_date?: string | null
          trans_doc_no?: string | null
          trans_mode?: string | null
          transporter_id?: string | null
          transporter_name?: string | null
          updated_at?: string
          valid_till?: string | null
          vehicle_no?: string | null
          vehicle_type?: string | null
        }
        Update: {
          challan_id?: string | null
          created_at?: string
          created_by?: string | null
          distance_km?: number | null
          doc_date?: string | null
          doc_no?: string | null
          doc_type?: string
          ewb_date?: string | null
          ewb_no?: string
          generated_via?: string
          godown_move_id?: string | null
          id?: string
          irn?: string | null
          organization_id?: string
          purchase_return_id?: string | null
          sale_id?: string | null
          status?: string
          sub_supply_desc?: string | null
          sub_supply_type?: string | null
          test_mode?: boolean
          to_pin?: string | null
          to_place?: string | null
          to_state_code?: string | null
          trans_doc_date?: string | null
          trans_doc_no?: string | null
          trans_mode?: string | null
          transporter_id?: string | null
          transporter_name?: string | null
          updated_at?: string
          valid_till?: string | null
          vehicle_no?: string | null
          vehicle_type?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "eway_bills_challan_id_fkey"
            columns: ["challan_id"]
            isOneToOne: false
            referencedRelation: "delivery_challans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "eway_bills_godown_move_id_fkey"
            columns: ["godown_move_id"]
            isOneToOne: false
            referencedRelation: "godown_moves"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "eway_bills_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "eway_bills_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "eway_bills_purchase_return_id_fkey"
            columns: ["purchase_return_id"]
            isOneToOne: false
            referencedRelation: "purchase_returns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "eway_bills_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "eway_bills_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales_with_customer"
            referencedColumns: ["id"]
          },
        ]
      }
      expense_categories: {
        Row: {
          created_at: string | null
          description: string | null
          display_order: number | null
          id: string
          is_active: boolean | null
          ledger_account_id: string | null
          name: string
          organization_id: string
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          description?: string | null
          display_order?: number | null
          id?: string
          is_active?: boolean | null
          ledger_account_id?: string | null
          name: string
          organization_id: string
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          description?: string | null
          display_order?: number | null
          id?: string
          is_active?: boolean | null
          ledger_account_id?: string | null
          name?: string
          organization_id?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "expense_categories_ledger_account_id_fkey"
            columns: ["ledger_account_id"]
            isOneToOne: false
            referencedRelation: "chart_of_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "expense_categories_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "expense_categories_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      fee_heads: {
        Row: {
          created_at: string | null
          description: string | null
          display_order: number | null
          head_name: string
          id: string
          is_active: boolean | null
          is_refundable: boolean | null
          organization_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          description?: string | null
          display_order?: number | null
          head_name: string
          id?: string
          is_active?: boolean | null
          is_refundable?: boolean | null
          organization_id: string
        }
        Update: {
          created_at?: string | null
          description?: string | null
          display_order?: number | null
          head_name?: string
          id?: string
          is_active?: boolean | null
          is_refundable?: boolean | null
          organization_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "fee_heads_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fee_heads_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      fee_receipt_sequence: {
        Row: {
          financial_year: string
          id: number
          next_sequence: number
          organization_id: string
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          financial_year: string
          id?: number
          next_sequence?: number
          organization_id: string
          updated_at?: string | null
        }
        Update: {
          financial_year?: string
          id?: number
          next_sequence?: number
          organization_id?: string
          updated_at?: string | null
        }
        Relationships: []
      }
      fee_schedules: {
        Row: {
          academic_year_id: string
          class_id: string | null
          created_at: string | null
          due_date: string
          fee_head_id: string | null
          id: string
          organization_id: string
          period_end: string | null
          period_name: string | null
          period_start: string | null
        }
        ComputedFields: never
        Insert: {
          academic_year_id: string
          class_id?: string | null
          created_at?: string | null
          due_date: string
          fee_head_id?: string | null
          id?: string
          organization_id: string
          period_end?: string | null
          period_name?: string | null
          period_start?: string | null
        }
        Update: {
          academic_year_id?: string
          class_id?: string | null
          created_at?: string | null
          due_date?: string
          fee_head_id?: string | null
          id?: string
          organization_id?: string
          period_end?: string | null
          period_name?: string | null
          period_start?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "fee_schedules_academic_year_id_fkey"
            columns: ["academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_years"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fee_schedules_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "school_classes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fee_schedules_fee_head_id_fkey"
            columns: ["fee_head_id"]
            isOneToOne: false
            referencedRelation: "fee_heads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fee_schedules_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fee_schedules_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      fee_structure_history: {
        Row: {
          academic_year_id: string
          changed_at: string
          changed_by: string | null
          class_id: string
          fee_head_id: string
          fee_structure_id: string | null
          id: string
          new_amount: number | null
          new_frequency: string | null
          notes: string | null
          old_amount: number | null
          old_frequency: string | null
          organization_id: string
        }
        ComputedFields: never
        Insert: {
          academic_year_id: string
          changed_at?: string
          changed_by?: string | null
          class_id: string
          fee_head_id: string
          fee_structure_id?: string | null
          id?: string
          new_amount?: number | null
          new_frequency?: string | null
          notes?: string | null
          old_amount?: number | null
          old_frequency?: string | null
          organization_id: string
        }
        Update: {
          academic_year_id?: string
          changed_at?: string
          changed_by?: string | null
          class_id?: string
          fee_head_id?: string
          fee_structure_id?: string | null
          id?: string
          new_amount?: number | null
          new_frequency?: string | null
          notes?: string | null
          old_amount?: number | null
          old_frequency?: string | null
          organization_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "fee_structure_history_academic_year_id_fkey"
            columns: ["academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_years"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fee_structure_history_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "school_classes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fee_structure_history_fee_head_id_fkey"
            columns: ["fee_head_id"]
            isOneToOne: false
            referencedRelation: "fee_heads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fee_structure_history_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fee_structure_history_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      fee_structures: {
        Row: {
          academic_year_id: string
          amount: number
          class_id: string
          created_at: string | null
          due_day: number | null
          fee_head_id: string
          frequency: string
          id: string
          late_fee_after_days: number | null
          late_fee_amount: number | null
          organization_id: string
        }
        ComputedFields: never
        Insert: {
          academic_year_id: string
          amount: number
          class_id: string
          created_at?: string | null
          due_day?: number | null
          fee_head_id: string
          frequency?: string
          id?: string
          late_fee_after_days?: number | null
          late_fee_amount?: number | null
          organization_id: string
        }
        Update: {
          academic_year_id?: string
          amount?: number
          class_id?: string
          created_at?: string | null
          due_day?: number | null
          fee_head_id?: string
          frequency?: string
          id?: string
          late_fee_after_days?: number | null
          late_fee_amount?: number | null
          organization_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "fee_structures_academic_year_id_fkey"
            columns: ["academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_years"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fee_structures_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "school_classes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fee_structures_fee_head_id_fkey"
            columns: ["fee_head_id"]
            isOneToOne: false
            referencedRelation: "fee_heads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fee_structures_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fee_structures_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      gift_redemptions: {
        Row: {
          customer_id: string
          gift_reward_id: string
          id: string
          notes: string | null
          organization_id: string
          points_used: number
          redeemed_at: string | null
          redeemed_by: string | null
        }
        ComputedFields: never
        Insert: {
          customer_id: string
          gift_reward_id: string
          id?: string
          notes?: string | null
          organization_id: string
          points_used: number
          redeemed_at?: string | null
          redeemed_by?: string | null
        }
        Update: {
          customer_id?: string
          gift_reward_id?: string
          id?: string
          notes?: string | null
          organization_id?: string
          points_used?: number
          redeemed_at?: string | null
          redeemed_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "gift_redemptions_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "gift_redemptions_gift_reward_id_fkey"
            columns: ["gift_reward_id"]
            isOneToOne: false
            referencedRelation: "gift_rewards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "gift_redemptions_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "gift_redemptions_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      gift_rewards: {
        Row: {
          created_at: string | null
          description: string | null
          gift_name: string
          id: string
          is_active: boolean
          organization_id: string
          points_required: number
          stock_qty: number
          updated_at: string | null
          valid_from: string
          valid_until: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          description?: string | null
          gift_name: string
          id?: string
          is_active?: boolean
          organization_id: string
          points_required?: number
          stock_qty?: number
          updated_at?: string | null
          valid_from?: string
          valid_until?: string | null
        }
        Update: {
          created_at?: string | null
          description?: string | null
          gift_name?: string
          id?: string
          is_active?: boolean
          organization_id?: string
          points_required?: number
          stock_qty?: number
          updated_at?: string | null
          valid_from?: string
          valid_until?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "gift_rewards_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "gift_rewards_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      gl_auto_posting_orgs: {
        Row: {
          enabled_at: string
          enabled_by: string | null
          organization_id: string
        }
        ComputedFields: never
        Insert: {
          enabled_at?: string
          enabled_by?: string | null
          organization_id: string
        }
        Update: {
          enabled_at?: string
          enabled_by?: string | null
          organization_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "gl_auto_posting_orgs_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "gl_auto_posting_orgs_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      godown_doc_places: {
        Row: {
          doc_id: string
          godown_id: string
          organization_id: string
          ref_type: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          doc_id: string
          godown_id: string
          organization_id: string
          ref_type: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          doc_id?: string
          godown_id?: string
          organization_id?: string
          ref_type?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "godown_doc_places_godown_id_fkey"
            columns: ["godown_id"]
            isOneToOne: false
            referencedRelation: "godowns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "godown_doc_places_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "godown_doc_places_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      godown_move_items: {
        Row: {
          id: string
          move_id: string
          organization_id: string
          product_id: string | null
          qty: number
          rate: number
          value: number
          variant_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          move_id: string
          organization_id: string
          product_id?: string | null
          qty: number
          rate?: number
          value?: number
          variant_id: string
        }
        Update: {
          id?: string
          move_id?: string
          organization_id?: string
          product_id?: string | null
          qty?: number
          rate?: number
          value?: number
          variant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "godown_move_items_move_id_fkey"
            columns: ["move_id"]
            isOneToOne: false
            referencedRelation: "godown_moves"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "godown_move_items_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "godown_move_items_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "godown_move_items_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      godown_moves: {
        Row: {
          cancelled_at: string | null
          cancelled_by: string | null
          created_at: string
          created_by: string | null
          from_godown_id: string
          id: string
          move_date: string
          move_no: string | null
          note: string | null
          organization_id: string
          ref_id: string | null
          ref_no: string | null
          ref_type: string
          status: string
          to_godown_id: string
          total_qty: number
          total_value: number
          transport: Json | null
        }
        ComputedFields: never
        Insert: {
          cancelled_at?: string | null
          cancelled_by?: string | null
          created_at?: string
          created_by?: string | null
          from_godown_id: string
          id?: string
          move_date?: string
          move_no?: string | null
          note?: string | null
          organization_id: string
          ref_id?: string | null
          ref_no?: string | null
          ref_type?: string
          status?: string
          to_godown_id: string
          total_qty?: number
          total_value?: number
          transport?: Json | null
        }
        Update: {
          cancelled_at?: string | null
          cancelled_by?: string | null
          created_at?: string
          created_by?: string | null
          from_godown_id?: string
          id?: string
          move_date?: string
          move_no?: string | null
          note?: string | null
          organization_id?: string
          ref_id?: string | null
          ref_no?: string | null
          ref_type?: string
          status?: string
          to_godown_id?: string
          total_qty?: number
          total_value?: number
          transport?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "godown_moves_from_godown_id_fkey"
            columns: ["from_godown_id"]
            isOneToOne: false
            referencedRelation: "godowns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "godown_moves_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "godown_moves_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "godown_moves_to_godown_id_fkey"
            columns: ["to_godown_id"]
            isOneToOne: false
            referencedRelation: "godowns"
            referencedColumns: ["id"]
          },
        ]
      }
      godown_purchase_bills: {
        Row: {
          bill_id: string
          godown_id: string
          organization_id: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          bill_id: string
          godown_id: string
          organization_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          bill_id?: string
          godown_id?: string
          organization_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "godown_purchase_bills_bill_id_fkey"
            columns: ["bill_id"]
            isOneToOne: true
            referencedRelation: "purchase_bills"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "godown_purchase_bills_bill_id_fkey"
            columns: ["bill_id"]
            isOneToOne: true
            referencedRelation: "supplier_bill_payment_voucher_drift"
            referencedColumns: ["bill_id"]
          },
          {
            foreignKeyName: "godown_purchase_bills_godown_id_fkey"
            columns: ["godown_id"]
            isOneToOne: false
            referencedRelation: "godowns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "godown_purchase_bills_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "godown_purchase_bills_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      godown_stock: {
        Row: {
          godown_id: string
          organization_id: string
          qty: number
          updated_at: string
          variant_id: string
        }
        ComputedFields: never
        Insert: {
          godown_id: string
          organization_id: string
          qty?: number
          updated_at?: string
          variant_id: string
        }
        Update: {
          godown_id?: string
          organization_id?: string
          qty?: number
          updated_at?: string
          variant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "godown_stock_godown_id_fkey"
            columns: ["godown_id"]
            isOneToOne: false
            referencedRelation: "godowns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "godown_stock_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "godown_stock_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "godown_stock_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      godowns: {
        Row: {
          address: string | null
          code: string | null
          contact_name: string | null
          contact_phone: string | null
          created_at: string
          created_by: string | null
          godown_type: string
          id: string
          is_active: boolean
          name: string
          notes: string | null
          organization_id: string
          pincode: string | null
          sort_order: number
          supplier_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          code?: string | null
          contact_name?: string | null
          contact_phone?: string | null
          created_at?: string
          created_by?: string | null
          godown_type?: string
          id?: string
          is_active?: boolean
          name: string
          notes?: string | null
          organization_id: string
          pincode?: string | null
          sort_order?: number
          supplier_id?: string | null
          updated_at?: string
        }
        Update: {
          address?: string | null
          code?: string | null
          contact_name?: string | null
          contact_phone?: string | null
          created_at?: string
          created_by?: string | null
          godown_type?: string
          id?: string
          is_active?: boolean
          name?: string
          notes?: string | null
          organization_id?: string
          pincode?: string | null
          sort_order?: number
          supplier_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "godowns_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "godowns_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "godowns_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      import_templates: {
        Row: {
          created_at: string | null
          excel_headers: string[] | null
          field_mappings: NonNullable<Json>
          id: string
          import_type: string
          organization_id: string
          template_name: string
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          excel_headers?: string[] | null
          field_mappings?: NonNullable<Json>
          id?: string
          import_type: string
          organization_id: string
          template_name: string
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          excel_headers?: string[] | null
          field_mappings?: NonNullable<Json>
          id?: string
          import_type?: string
          organization_id?: string
          template_name?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "import_templates_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "import_templates_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      invariant_daily_snapshot: {
        Row: {
          check_name: string
          created_at: string
          id: string
          organization_id: string | null
          snapshot_date: string
          total_detail: number
          violation_count: number
        }
        ComputedFields: never
        Insert: {
          check_name: string
          created_at?: string
          id?: string
          organization_id?: string | null
          snapshot_date?: string
          total_detail?: number
          violation_count?: number
        }
        Update: {
          check_name?: string
          created_at?: string
          id?: string
          organization_id?: string | null
          snapshot_date?: string
          total_detail?: number
          violation_count?: number
        }
        Relationships: []
      }
      invoice_adjustments: {
        Row: {
          adjusted_by: string | null
          adjustment_date: string
          adjustment_type: string
          amount_applied: number
          created_at: string
          id: string
          idempotency_key: string | null
          invoice_id: string
          notes: string | null
          organization_id: string
          released_at: string | null
          source_document_id: string | null
        }
        ComputedFields: never
        Insert: {
          adjusted_by?: string | null
          adjustment_date?: string
          adjustment_type: string
          amount_applied: number
          created_at?: string
          id?: string
          idempotency_key?: string | null
          invoice_id: string
          notes?: string | null
          organization_id: string
          released_at?: string | null
          source_document_id?: string | null
        }
        Update: {
          adjusted_by?: string | null
          adjustment_date?: string
          adjustment_type?: string
          amount_applied?: number
          created_at?: string
          id?: string
          idempotency_key?: string | null
          invoice_id?: string
          notes?: string | null
          organization_id?: string
          released_at?: string | null
          source_document_id?: string | null
        }
        Relationships: []
      }
      journal_entries: {
        Row: {
          bank_account_id: string | null
          created_at: string
          date: string
          description: string | null
          id: string
          is_reversed: boolean
          organization_id: string
          reference_id: string | null
          reference_type: string
          reversed_journal_id: string | null
          total_amount: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          bank_account_id?: string | null
          created_at?: string
          date: string
          description?: string | null
          id?: string
          is_reversed?: boolean
          organization_id: string
          reference_id?: string | null
          reference_type: string
          reversed_journal_id?: string | null
          total_amount?: number
          updated_at?: string
        }
        Update: {
          bank_account_id?: string | null
          created_at?: string
          date?: string
          description?: string | null
          id?: string
          is_reversed?: boolean
          organization_id?: string
          reference_id?: string | null
          reference_type?: string
          reversed_journal_id?: string | null
          total_amount?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "journal_entries_bank_account_id_fkey"
            columns: ["bank_account_id"]
            isOneToOne: false
            referencedRelation: "organization_bank_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "journal_entries_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "journal_entries_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "journal_entries_reversed_journal_id_fkey"
            columns: ["reversed_journal_id"]
            isOneToOne: false
            referencedRelation: "journal_entries"
            referencedColumns: ["id"]
          },
        ]
      }
      journal_lines: {
        Row: {
          account_id: string
          created_at: string
          credit_amount: number
          debit_amount: number
          id: string
          journal_entry_id: string
          party_id: string | null
          party_name_snapshot: string | null
          party_type: string | null
        }
        ComputedFields: never
        Insert: {
          account_id: string
          created_at?: string
          credit_amount?: number
          debit_amount?: number
          id?: string
          journal_entry_id: string
          party_id?: string | null
          party_name_snapshot?: string | null
          party_type?: string | null
        }
        Update: {
          account_id?: string
          created_at?: string
          credit_amount?: number
          debit_amount?: number
          id?: string
          journal_entry_id?: string
          party_id?: string | null
          party_name_snapshot?: string | null
          party_type?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "journal_lines_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "chart_of_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "journal_lines_journal_entry_id_fkey"
            columns: ["journal_entry_id"]
            isOneToOne: false
            referencedRelation: "journal_entries"
            referencedColumns: ["id"]
          },
        ]
      }
      kidzstock_barcode_swap_20260615: {
        Row: {
          new_barcode: string
          old_barcode: string
          swapped_at: string
          variant_id: string
        }
        ComputedFields: never
        Insert: {
          new_barcode: string
          old_barcode: string
          swapped_at?: string
          variant_id: string
        }
        Update: {
          new_barcode?: string
          old_barcode?: string
          swapped_at?: string
          variant_id?: string
        }
        Relationships: []
      }
      klear_trading_import_staging: {
        Row: {
          barcode: string | null
          color: string | null
          mrp: number | null
          product_name: string | null
          size: string | null
        }
        ComputedFields: never
        Insert: {
          barcode?: string | null
          color?: string | null
          mrp?: number | null
          product_name?: string | null
          size?: string | null
        }
        Update: {
          barcode?: string | null
          color?: string | null
          mrp?: number | null
          product_name?: string | null
          size?: string | null
        }
        Relationships: []
      }
      lead_app_settings: {
        Row: {
          messages: NonNullable<Json>
          organization_id: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          messages?: NonNullable<Json>
          organization_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          messages?: NonNullable<Json>
          organization_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "lead_app_settings_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lead_app_settings_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      lead_followups: {
        Row: {
          created_at: string
          created_by: string | null
          created_by_name: string | null
          id: string
          kind: string
          lead_id: string
          next_follow_up_date: string | null
          note: string
          organization_id: string
          outcome: string | null
          quotation_id: string | null
          status: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          id?: string
          kind?: string
          lead_id: string
          next_follow_up_date?: string | null
          note: string
          organization_id: string
          outcome?: string | null
          quotation_id?: string | null
          status?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          id?: string
          kind?: string
          lead_id?: string
          next_follow_up_date?: string | null
          note?: string
          organization_id?: string
          outcome?: string | null
          quotation_id?: string | null
          status?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "lead_followups_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lead_followups_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lead_followups_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "lead_followups_quotation_id_fkey"
            columns: ["quotation_id"]
            isOneToOne: false
            referencedRelation: "quotations"
            referencedColumns: ["id"]
          },
        ]
      }
      leads: {
        Row: {
          address: string | null
          assigned_employee_id: string | null
          city: string | null
          closed_at: string | null
          created_at: string
          created_by: string | null
          customer_id: string | null
          deleted_at: string | null
          email: string | null
          expected_value: number | null
          follow_up_date: string | null
          follow_up_time: string | null
          id: string
          lead_date: string
          mobile: string | null
          name: string
          organization_id: string
          requirement: string | null
          source: string | null
          stage: string
          status: string
          status_reason: string | null
          temperature: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          assigned_employee_id?: string | null
          city?: string | null
          closed_at?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          deleted_at?: string | null
          email?: string | null
          expected_value?: number | null
          follow_up_date?: string | null
          follow_up_time?: string | null
          id?: string
          lead_date?: string
          mobile?: string | null
          name: string
          organization_id: string
          requirement?: string | null
          source?: string | null
          stage?: string
          status?: string
          status_reason?: string | null
          temperature?: string | null
          updated_at?: string
        }
        Update: {
          address?: string | null
          assigned_employee_id?: string | null
          city?: string | null
          closed_at?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          deleted_at?: string | null
          email?: string | null
          expected_value?: number | null
          follow_up_date?: string | null
          follow_up_time?: string | null
          id?: string
          lead_date?: string
          mobile?: string | null
          name?: string
          organization_id?: string
          requirement?: string | null
          source?: string | null
          stage?: string
          status?: string
          status_reason?: string | null
          temperature?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "leads_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "leads_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "leads_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      ledger_opening_balances: {
        Row: {
          account_id: string
          as_of_date: string
          created_at: string
          credit_amount: number
          debit_amount: number
          id: string
          notes: string | null
          organization_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          account_id: string
          as_of_date: string
          created_at?: string
          credit_amount?: number
          debit_amount?: number
          id?: string
          notes?: string | null
          organization_id: string
          updated_at?: string
        }
        Update: {
          account_id?: string
          as_of_date?: string
          created_at?: string
          credit_amount?: number
          debit_amount?: number
          id?: string
          notes?: string | null
          organization_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "ledger_opening_balances_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "chart_of_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ledger_opening_balances_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ledger_opening_balances_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      legacy_invoices: {
        Row: {
          amount: number
          created_at: string | null
          customer_id: string | null
          customer_name: string
          id: string
          invoice_date: string
          invoice_number: string
          notes: string | null
          organization_id: string
          payment_status: string
          phone: string | null
          source: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          amount?: number
          created_at?: string | null
          customer_id?: string | null
          customer_name: string
          id?: string
          invoice_date: string
          invoice_number: string
          notes?: string | null
          organization_id: string
          payment_status?: string
          phone?: string | null
          source?: string | null
          updated_at?: string | null
        }
        Update: {
          amount?: number
          created_at?: string | null
          customer_id?: string | null
          customer_name?: string
          id?: string
          invoice_date?: string
          invoice_number?: string
          notes?: string | null
          organization_id?: string
          payment_status?: string
          phone?: string | null
          source?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "legacy_invoices_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "legacy_invoices_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "legacy_invoices_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      loan_payments: {
        Row: {
          amount: number
          cash_bank_account_id: string | null
          created_at: string
          created_by: string | null
          deleted_at: string | null
          due_date: string | null
          id: string
          installment_no: number | null
          interest_amount: number
          kind: string
          loan_id: string
          notes: string | null
          organization_id: string
          paid_on: string
          principal_amount: number
          voucher_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          cash_bank_account_id?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          due_date?: string | null
          id?: string
          installment_no?: number | null
          interest_amount?: number
          kind: string
          loan_id: string
          notes?: string | null
          organization_id: string
          paid_on: string
          principal_amount?: number
          voucher_id?: string | null
        }
        Update: {
          amount?: number
          cash_bank_account_id?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          due_date?: string | null
          id?: string
          installment_no?: number | null
          interest_amount?: number
          kind?: string
          loan_id?: string
          notes?: string | null
          organization_id?: string
          paid_on?: string
          principal_amount?: number
          voucher_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "loan_payments_cash_bank_account_id_fkey"
            columns: ["cash_bank_account_id"]
            isOneToOne: false
            referencedRelation: "chart_of_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loan_payments_loan_id_fkey"
            columns: ["loan_id"]
            isOneToOne: false
            referencedRelation: "loans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loan_payments_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loan_payments_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "loan_payments_voucher_id_fkey"
            columns: ["voucher_id"]
            isOneToOne: false
            referencedRelation: "voucher_entries"
            referencedColumns: ["id"]
          },
        ]
      }
      loans: {
        Row: {
          account_number: string | null
          cash_bank_account_id: string | null
          closed_on: string | null
          created_at: string
          created_by: string | null
          deleted_at: string | null
          disbursal_voucher_id: string | null
          disbursed_on: string
          emi_amount: number
          first_emi_date: string
          id: string
          interest_account_id: string | null
          interest_method: string
          interest_rate: number
          lender_name: string
          loan_account_id: string
          loan_name: string
          notes: string | null
          opening_loan: boolean
          organization_id: string
          principal: number
          processing_fee: number
          status: string
          tenure_months: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          account_number?: string | null
          cash_bank_account_id?: string | null
          closed_on?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          disbursal_voucher_id?: string | null
          disbursed_on: string
          emi_amount: number
          first_emi_date: string
          id?: string
          interest_account_id?: string | null
          interest_method?: string
          interest_rate?: number
          lender_name: string
          loan_account_id: string
          loan_name: string
          notes?: string | null
          opening_loan?: boolean
          organization_id: string
          principal: number
          processing_fee?: number
          status?: string
          tenure_months: number
          updated_at?: string
        }
        Update: {
          account_number?: string | null
          cash_bank_account_id?: string | null
          closed_on?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          disbursal_voucher_id?: string | null
          disbursed_on?: string
          emi_amount?: number
          first_emi_date?: string
          id?: string
          interest_account_id?: string | null
          interest_method?: string
          interest_rate?: number
          lender_name?: string
          loan_account_id?: string
          loan_name?: string
          notes?: string | null
          opening_loan?: boolean
          organization_id?: string
          principal?: number
          processing_fee?: number
          status?: string
          tenure_months?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "loans_cash_bank_account_id_fkey"
            columns: ["cash_bank_account_id"]
            isOneToOne: false
            referencedRelation: "chart_of_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loans_disbursal_voucher_id_fkey"
            columns: ["disbursal_voucher_id"]
            isOneToOne: false
            referencedRelation: "voucher_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loans_interest_account_id_fkey"
            columns: ["interest_account_id"]
            isOneToOne: false
            referencedRelation: "chart_of_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loans_loan_account_id_fkey"
            columns: ["loan_account_id"]
            isOneToOne: false
            referencedRelation: "chart_of_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loans_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loans_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      login_attempts: {
        Row: {
          attempt_type: string
          attempts: number | null
          created_at: string | null
          id: string
          identifier: string
          last_attempt_at: string | null
          locked_until: string | null
        }
        ComputedFields: never
        Insert: {
          attempt_type: string
          attempts?: number | null
          created_at?: string | null
          id?: string
          identifier: string
          last_attempt_at?: string | null
          locked_until?: string | null
        }
        Update: {
          attempt_type?: string
          attempts?: number | null
          created_at?: string | null
          id?: string
          identifier?: string
          last_attempt_at?: string | null
          locked_until?: string | null
        }
        Relationships: []
      }
      mfg_design_materials: {
        Row: {
          created_at: string
          design_id: string
          id: string
          material_product_id: string
          material_type: string
          organization_id: string
          qty_per_piece: number
          sort_order: number
          wastage_percent: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          design_id: string
          id?: string
          material_product_id: string
          material_type?: string
          organization_id: string
          qty_per_piece: number
          sort_order?: number
          wastage_percent?: number
        }
        Update: {
          created_at?: string
          design_id?: string
          id?: string
          material_product_id?: string
          material_type?: string
          organization_id?: string
          qty_per_piece?: number
          sort_order?: number
          wastage_percent?: number
        }
        Relationships: [
          {
            foreignKeyName: "mfg_design_materials_design_id_fkey"
            columns: ["design_id"]
            isOneToOne: false
            referencedRelation: "mfg_designs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mfg_design_materials_material_product_id_fkey"
            columns: ["material_product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mfg_design_materials_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mfg_design_materials_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      mfg_design_stage_rates: {
        Row: {
          design_id: string
          id: string
          organization_id: string
          rate: number
          stage_id: string
        }
        ComputedFields: never
        Insert: {
          design_id: string
          id?: string
          organization_id: string
          rate?: number
          stage_id: string
        }
        Update: {
          design_id?: string
          id?: string
          organization_id?: string
          rate?: number
          stage_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "mfg_design_stage_rates_design_id_fkey"
            columns: ["design_id"]
            isOneToOne: false
            referencedRelation: "mfg_designs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mfg_design_stage_rates_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mfg_design_stage_rates_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "mfg_design_stage_rates_stage_id_fkey"
            columns: ["stage_id"]
            isOneToOne: false
            referencedRelation: "mfg_stages"
            referencedColumns: ["id"]
          },
        ]
      }
      mfg_designs: {
        Row: {
          active: boolean
          created_at: string
          created_by: string | null
          design_name: string | null
          design_no: string
          finished_product_id: string | null
          id: string
          notes: string | null
          organization_id: string
          overhead_per_piece: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          created_by?: string | null
          design_name?: string | null
          design_no: string
          finished_product_id?: string | null
          id?: string
          notes?: string | null
          organization_id: string
          overhead_per_piece?: number
          updated_at?: string
        }
        Update: {
          active?: boolean
          created_at?: string
          created_by?: string | null
          design_name?: string | null
          design_no?: string
          finished_product_id?: string | null
          id?: string
          notes?: string | null
          organization_id?: string
          overhead_per_piece?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "mfg_designs_finished_product_id_fkey"
            columns: ["finished_product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mfg_designs_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mfg_designs_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      mfg_fabric_ledger: {
        Row: {
          created_at: string
          created_by: string | null
          entry_date: string
          entry_type: string
          id: string
          lot_id: string | null
          meters: number
          organization_id: string
          reason: string | null
          signed_meters: number | null
          variant_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          entry_date?: string
          entry_type: string
          id?: string
          lot_id?: string | null
          meters: number
          organization_id: string
          reason?: string | null
          signed_meters?: never
          variant_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          entry_date?: string
          entry_type?: string
          id?: string
          lot_id?: string | null
          meters?: number
          organization_id?: string
          reason?: string | null
          signed_meters?: never
          variant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "mfg_fabric_ledger_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mfg_fabric_ledger_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "mfg_fabric_ledger_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      mfg_job_cards: {
        Row: {
          closed_short_qty: number
          created_at: string
          created_by: string | null
          due_date: string | null
          employee_id: string | null
          id: string
          lot_id: string
          notes: string | null
          organization_id: string
          rate: number
          sent_date: string
          sent_qty: number
          stage_id: string
          status: string
          supplier_id: string | null
          updated_at: string
          worker_name: string
          worker_type: string
        }
        ComputedFields: never
        Insert: {
          closed_short_qty?: number
          created_at?: string
          created_by?: string | null
          due_date?: string | null
          employee_id?: string | null
          id?: string
          lot_id: string
          notes?: string | null
          organization_id: string
          rate?: number
          sent_date?: string
          sent_qty: number
          stage_id: string
          status?: string
          supplier_id?: string | null
          updated_at?: string
          worker_name: string
          worker_type: string
        }
        Update: {
          closed_short_qty?: number
          created_at?: string
          created_by?: string | null
          due_date?: string | null
          employee_id?: string | null
          id?: string
          lot_id?: string
          notes?: string | null
          organization_id?: string
          rate?: number
          sent_date?: string
          sent_qty?: number
          stage_id?: string
          status?: string
          supplier_id?: string | null
          updated_at?: string
          worker_name?: string
          worker_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "mfg_job_cards_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mfg_job_cards_lot_id_fkey"
            columns: ["lot_id"]
            isOneToOne: false
            referencedRelation: "mfg_lots"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mfg_job_cards_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mfg_job_cards_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "mfg_job_cards_stage_id_fkey"
            columns: ["stage_id"]
            isOneToOne: false
            referencedRelation: "mfg_stages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mfg_job_cards_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      mfg_job_receipts: {
        Row: {
          created_at: string
          created_by: string | null
          good_qty: number
          id: string
          job_card_id: string
          lot_id: string
          organization_id: string
          reason: string | null
          received_date: string
          rejected_qty: number
          wasted_qty: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          good_qty?: number
          id?: string
          job_card_id: string
          lot_id: string
          organization_id: string
          reason?: string | null
          received_date?: string
          rejected_qty?: number
          wasted_qty?: number
        }
        Update: {
          created_at?: string
          created_by?: string | null
          good_qty?: number
          id?: string
          job_card_id?: string
          lot_id?: string
          organization_id?: string
          reason?: string | null
          received_date?: string
          rejected_qty?: number
          wasted_qty?: number
        }
        Relationships: [
          {
            foreignKeyName: "mfg_job_receipts_job_card_id_fkey"
            columns: ["job_card_id"]
            isOneToOne: false
            referencedRelation: "mfg_job_cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mfg_job_receipts_lot_id_fkey"
            columns: ["lot_id"]
            isOneToOne: false
            referencedRelation: "mfg_lots"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mfg_job_receipts_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mfg_job_receipts_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      mfg_lot_finishes: {
        Row: {
          cost_per_piece: number
          created_at: string
          created_by: string | null
          id: string
          lot_id: string
          organization_id: string
          qty: number
          variant_id: string
        }
        ComputedFields: never
        Insert: {
          cost_per_piece?: number
          created_at?: string
          created_by?: string | null
          id?: string
          lot_id: string
          organization_id: string
          qty: number
          variant_id: string
        }
        Update: {
          cost_per_piece?: number
          created_at?: string
          created_by?: string | null
          id?: string
          lot_id?: string
          organization_id?: string
          qty?: number
          variant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "mfg_lot_finishes_lot_id_fkey"
            columns: ["lot_id"]
            isOneToOne: false
            referencedRelation: "mfg_lots"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mfg_lot_finishes_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mfg_lot_finishes_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "mfg_lot_finishes_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      mfg_lot_rolls: {
        Row: {
          cancelled_at: string | null
          created_at: string
          created_by: string | null
          id: string
          issued_meters: number
          leftover_action: string | null
          leftover_meters: number
          lot_id: string
          organization_id: string
          pur_price: number
          variant_id: string
        }
        ComputedFields: never
        Insert: {
          cancelled_at?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          issued_meters: number
          leftover_action?: string | null
          leftover_meters?: number
          lot_id: string
          organization_id: string
          pur_price?: number
          variant_id: string
        }
        Update: {
          cancelled_at?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          issued_meters?: number
          leftover_action?: string | null
          leftover_meters?: number
          lot_id?: string
          organization_id?: string
          pur_price?: number
          variant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "mfg_lot_rolls_lot_id_fkey"
            columns: ["lot_id"]
            isOneToOne: false
            referencedRelation: "mfg_lots"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mfg_lot_rolls_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mfg_lot_rolls_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "mfg_lot_rolls_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      mfg_lot_sizes: {
        Row: {
          cut_qty: number
          finished_qty: number
          id: string
          lot_id: string
          organization_id: string
          planned_qty: number
          sort_order: number
          variant_id: string
        }
        ComputedFields: never
        Insert: {
          cut_qty?: number
          finished_qty?: number
          id?: string
          lot_id: string
          organization_id: string
          planned_qty?: number
          sort_order?: number
          variant_id: string
        }
        Update: {
          cut_qty?: number
          finished_qty?: number
          id?: string
          lot_id?: string
          organization_id?: string
          planned_qty?: number
          sort_order?: number
          variant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "mfg_lot_sizes_lot_id_fkey"
            columns: ["lot_id"]
            isOneToOne: false
            referencedRelation: "mfg_lots"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mfg_lot_sizes_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mfg_lot_sizes_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "mfg_lot_sizes_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      mfg_lots: {
        Row: {
          created_at: string
          created_by: string | null
          cut_at: string | null
          cutting_employee_id: string | null
          cutting_rate: number
          cutting_supplier_id: string | null
          cutting_worker_name: string | null
          cutting_worker_type: string | null
          design_id: string | null
          end_bits_action: string
          finished_at: string | null
          finished_product_id: string
          id: string
          lot_date: string
          lot_no: string
          notes: string | null
          organization_id: string
          sale_order_id: string | null
          stage_ids: string[]
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          cut_at?: string | null
          cutting_employee_id?: string | null
          cutting_rate?: number
          cutting_supplier_id?: string | null
          cutting_worker_name?: string | null
          cutting_worker_type?: string | null
          design_id?: string | null
          end_bits_action?: string
          finished_at?: string | null
          finished_product_id: string
          id?: string
          lot_date?: string
          lot_no: string
          notes?: string | null
          organization_id: string
          sale_order_id?: string | null
          stage_ids?: string[]
          status?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          cut_at?: string | null
          cutting_employee_id?: string | null
          cutting_rate?: number
          cutting_supplier_id?: string | null
          cutting_worker_name?: string | null
          cutting_worker_type?: string | null
          design_id?: string | null
          end_bits_action?: string
          finished_at?: string | null
          finished_product_id?: string
          id?: string
          lot_date?: string
          lot_no?: string
          notes?: string | null
          organization_id?: string
          sale_order_id?: string | null
          stage_ids?: string[]
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "mfg_lots_cutting_employee_id_fkey"
            columns: ["cutting_employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mfg_lots_cutting_supplier_id_fkey"
            columns: ["cutting_supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mfg_lots_design_id_fkey"
            columns: ["design_id"]
            isOneToOne: false
            referencedRelation: "mfg_designs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mfg_lots_finished_product_id_fkey"
            columns: ["finished_product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mfg_lots_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mfg_lots_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "mfg_lots_sale_order_id_fkey"
            columns: ["sale_order_id"]
            isOneToOne: false
            referencedRelation: "sale_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      mfg_packing_items: {
        Row: {
          id: string
          organization_id: string
          packing_id: string
          qty: number
          variant_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          organization_id: string
          packing_id: string
          qty: number
          variant_id: string
        }
        Update: {
          id?: string
          organization_id?: string
          packing_id?: string
          qty?: number
          variant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "mfg_packing_items_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mfg_packing_items_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "mfg_packing_items_packing_id_fkey"
            columns: ["packing_id"]
            isOneToOne: false
            referencedRelation: "mfg_packings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mfg_packing_items_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      mfg_packings: {
        Row: {
          cartons: number
          created_at: string
          created_by: string | null
          dispatch_note: string | null
          dispatched_at: string | null
          id: string
          lot_id: string
          notes: string | null
          organization_id: string
          packed_by: string | null
          packed_date: string
          packing_no: string
          status: string
          updated_at: string
          warehouse_location: string | null
        }
        ComputedFields: never
        Insert: {
          cartons?: number
          created_at?: string
          created_by?: string | null
          dispatch_note?: string | null
          dispatched_at?: string | null
          id?: string
          lot_id: string
          notes?: string | null
          organization_id: string
          packed_by?: string | null
          packed_date?: string
          packing_no: string
          status?: string
          updated_at?: string
          warehouse_location?: string | null
        }
        Update: {
          cartons?: number
          created_at?: string
          created_by?: string | null
          dispatch_note?: string | null
          dispatched_at?: string | null
          id?: string
          lot_id?: string
          notes?: string | null
          organization_id?: string
          packed_by?: string | null
          packed_date?: string
          packing_no?: string
          status?: string
          updated_at?: string
          warehouse_location?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "mfg_packings_lot_id_fkey"
            columns: ["lot_id"]
            isOneToOne: false
            referencedRelation: "mfg_lots"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mfg_packings_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mfg_packings_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      mfg_photos: {
        Row: {
          caption: string | null
          created_at: string
          created_by: string | null
          id: string
          image_url: string
          job_card_id: string | null
          lot_id: string | null
          organization_id: string
          packing_id: string | null
          stage_id: string | null
          step: string
        }
        ComputedFields: never
        Insert: {
          caption?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          image_url: string
          job_card_id?: string | null
          lot_id?: string | null
          organization_id: string
          packing_id?: string | null
          stage_id?: string | null
          step: string
        }
        Update: {
          caption?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          image_url?: string
          job_card_id?: string | null
          lot_id?: string | null
          organization_id?: string
          packing_id?: string | null
          stage_id?: string | null
          step?: string
        }
        Relationships: [
          {
            foreignKeyName: "mfg_photos_job_card_id_fkey"
            columns: ["job_card_id"]
            isOneToOne: false
            referencedRelation: "mfg_job_cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mfg_photos_lot_id_fkey"
            columns: ["lot_id"]
            isOneToOne: false
            referencedRelation: "mfg_lots"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mfg_photos_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mfg_photos_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "mfg_photos_packing_fk"
            columns: ["packing_id"]
            isOneToOne: false
            referencedRelation: "mfg_packings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mfg_photos_stage_id_fkey"
            columns: ["stage_id"]
            isOneToOne: false
            referencedRelation: "mfg_stages"
            referencedColumns: ["id"]
          },
        ]
      }
      mfg_stages: {
        Row: {
          active: boolean
          allowed_days: number | null
          allowed_wastage_percent: number | null
          created_at: string
          default_rate: number
          id: string
          is_cutting: boolean
          name: string
          notes: string | null
          organization_id: string
          sequence: number
          updated_at: string
          work_type: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          allowed_days?: number | null
          allowed_wastage_percent?: number | null
          created_at?: string
          default_rate?: number
          id?: string
          is_cutting?: boolean
          name: string
          notes?: string | null
          organization_id: string
          sequence?: number
          updated_at?: string
          work_type?: string
        }
        Update: {
          active?: boolean
          allowed_days?: number | null
          allowed_wastage_percent?: number | null
          created_at?: string
          default_rate?: number
          id?: string
          is_cutting?: boolean
          name?: string
          notes?: string | null
          organization_id?: string
          sequence?: number
          updated_at?: string
          work_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "mfg_stages_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mfg_stages_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      mfg_workshop_entries: {
        Row: {
          cancelled_at: string | null
          cancelled_by: string | null
          challan_no: string | null
          created_at: string
          created_by: string | null
          entry_date: string
          entry_type: string
          group_id: string
          id: string
          job_rate: number
          notes: string | null
          organization_id: string
          prev_rate: number | null
          qty: number
          rate: number
          variant_id: string
          workshop_id: string
        }
        ComputedFields: never
        Insert: {
          cancelled_at?: string | null
          cancelled_by?: string | null
          challan_no?: string | null
          created_at?: string
          created_by?: string | null
          entry_date?: string
          entry_type: string
          group_id?: string
          id?: string
          job_rate?: number
          notes?: string | null
          organization_id: string
          prev_rate?: number | null
          qty: number
          rate?: number
          variant_id: string
          workshop_id: string
        }
        Update: {
          cancelled_at?: string | null
          cancelled_by?: string | null
          challan_no?: string | null
          created_at?: string
          created_by?: string | null
          entry_date?: string
          entry_type?: string
          group_id?: string
          id?: string
          job_rate?: number
          notes?: string | null
          organization_id?: string
          prev_rate?: number | null
          qty?: number
          rate?: number
          variant_id?: string
          workshop_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "mfg_workshop_entries_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mfg_workshop_entries_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "mfg_workshop_entries_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mfg_workshop_entries_workshop_id_fkey"
            columns: ["workshop_id"]
            isOneToOne: false
            referencedRelation: "mfg_workshops"
            referencedColumns: ["id"]
          },
        ]
      }
      mfg_workshops: {
        Row: {
          active: boolean
          address: string | null
          contact_person: string | null
          created_at: string
          created_by: string | null
          gstin: string | null
          id: string
          name: string
          notes: string | null
          organization_id: string
          phone: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          address?: string | null
          contact_person?: string | null
          created_at?: string
          created_by?: string | null
          gstin?: string | null
          id?: string
          name: string
          notes?: string | null
          organization_id: string
          phone?: string | null
          updated_at?: string
        }
        Update: {
          active?: boolean
          address?: string | null
          contact_person?: string | null
          created_at?: string
          created_by?: string | null
          gstin?: string | null
          id?: string
          name?: string
          notes?: string | null
          organization_id?: string
          phone?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "mfg_workshops_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mfg_workshops_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      offsite_backup_runs: {
        Row: {
          details: Json | null
          error_message: string | null
          finished_at: string | null
          id: string
          shops_copied: number
          shops_failed: number
          started_at: string
          status: string
          total_bytes: number
        }
        ComputedFields: never
        Insert: {
          details?: Json | null
          error_message?: string | null
          finished_at?: string | null
          id?: string
          shops_copied?: number
          shops_failed?: number
          started_at?: string
          status?: string
          total_bytes?: number
        }
        Update: {
          details?: Json | null
          error_message?: string | null
          finished_at?: string | null
          id?: string
          shops_copied?: number
          shops_failed?: number
          started_at?: string
          status?: string
          total_bytes?: number
        }
        Relationships: []
      }
      org_group_members: {
        Row: {
          group_id: string
          joined_at: string
          organization_id: string
        }
        ComputedFields: never
        Insert: {
          group_id: string
          joined_at?: string
          organization_id: string
        }
        Update: {
          group_id?: string
          joined_at?: string
          organization_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "org_group_members_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "org_groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "org_group_members_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "org_group_members_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      org_group_points_marks: {
        Row: {
          merged_at: string
          organization_id: string
          unmerged_at: string | null
        }
        ComputedFields: never
        Insert: {
          merged_at?: string
          organization_id: string
          unmerged_at?: string | null
        }
        Update: {
          merged_at?: string
          organization_id?: string
          unmerged_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "org_group_points_marks_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "org_group_points_marks_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      org_groups: {
        Row: {
          barcode_next: number | null
          created_at: string
          created_by: string | null
          id: string
          main_organization_id: string
          name: string
          share_barcodes: boolean
          share_customers: boolean
          share_points: boolean
          share_products: boolean
          share_stock: boolean
          share_suppliers: boolean
          share_whatsapp: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          barcode_next?: number | null
          created_at?: string
          created_by?: string | null
          id?: string
          main_organization_id: string
          name: string
          share_barcodes?: boolean
          share_customers?: boolean
          share_points?: boolean
          share_products?: boolean
          share_stock?: boolean
          share_suppliers?: boolean
          share_whatsapp?: boolean
          updated_at?: string
        }
        Update: {
          barcode_next?: number | null
          created_at?: string
          created_by?: string | null
          id?: string
          main_organization_id?: string
          name?: string
          share_barcodes?: boolean
          share_customers?: boolean
          share_points?: boolean
          share_products?: boolean
          share_stock?: boolean
          share_suppliers?: boolean
          share_whatsapp?: boolean
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "org_groups_main_organization_id_fkey"
            columns: ["main_organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "org_groups_main_organization_id_fkey"
            columns: ["main_organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      organization_bank_accounts: {
        Row: {
          account_holder: string | null
          account_number: string | null
          bank_name: string
          branch: string | null
          created_at: string
          deleted_at: string | null
          id: string
          ifsc_code: string | null
          is_default: boolean
          organization_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          account_holder?: string | null
          account_number?: string | null
          bank_name: string
          branch?: string | null
          created_at?: string
          deleted_at?: string | null
          id?: string
          ifsc_code?: string | null
          is_default?: boolean
          organization_id: string
          updated_at?: string
        }
        Update: {
          account_holder?: string | null
          account_number?: string | null
          bank_name?: string
          branch?: string | null
          created_at?: string
          deleted_at?: string | null
          id?: string
          ifsc_code?: string | null
          is_default?: boolean
          organization_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "organization_bank_accounts_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organization_bank_accounts_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      organization_label_templates_backup: {
        Row: {
          created_at: string
          description: string | null
          id: string
          is_default: boolean | null
          organization_id: string
          organization_name: string
          template_config: NonNullable<Json>
          template_name: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          is_default?: boolean | null
          organization_id: string
          organization_name: string
          template_config: NonNullable<Json>
          template_name: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          is_default?: boolean | null
          organization_id?: string
          organization_name?: string
          template_config?: NonNullable<Json>
          template_name?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "organization_label_templates_backup_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organization_label_templates_backup_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      organization_members: {
        Row: {
          created_at: string
          id: string
          organization_id: string
          role: Database["public"]["Enums"]["app_role"]
          shop_name: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          organization_id: string
          role?: Database["public"]["Enums"]["app_role"]
          shop_name?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          organization_id?: string
          role?: Database["public"]["Enums"]["app_role"]
          shop_name?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "organization_members_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organization_members_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      organization_reset_audit: {
        Row: {
          confirmation_name: string
          created_at: string
          errors: Json | null
          id: string
          organization_id: string
          performed_by: string
          reset_mode: string | null
          tables_cleared: Json | null
        }
        ComputedFields: never
        Insert: {
          confirmation_name: string
          created_at?: string
          errors?: Json | null
          id?: string
          organization_id: string
          performed_by: string
          reset_mode?: string | null
          tables_cleared?: Json | null
        }
        Update: {
          confirmation_name?: string
          created_at?: string
          errors?: Json | null
          id?: string
          organization_id?: string
          performed_by?: string
          reset_mode?: string | null
          tables_cleared?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "organization_reset_audit_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organization_reset_audit_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      organizations: {
        Row: {
          created_at: string
          enabled_features: NonNullable<Json>
          id: string
          is_suspended: boolean
          name: string
          organization_number: number | null
          organization_type: string
          public_subdomain: string | null
          settings: NonNullable<Json>
          slug: string
          subscription_tier: Database["public"]["Enums"]["subscription_tier"]
          suspension_reason: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          enabled_features?: NonNullable<Json>
          id?: string
          is_suspended?: boolean
          name: string
          organization_number?: number | null
          organization_type?: string
          public_subdomain?: string | null
          settings?: NonNullable<Json>
          slug: string
          subscription_tier?: Database["public"]["Enums"]["subscription_tier"]
          suspension_reason?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          enabled_features?: NonNullable<Json>
          id?: string
          is_suspended?: boolean
          name?: string
          organization_number?: number | null
          organization_type?: string
          public_subdomain?: string | null
          settings?: NonNullable<Json>
          slug?: string
          subscription_tier?: Database["public"]["Enums"]["subscription_tier"]
          suspension_reason?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      owner_alert_reads: {
        Row: {
          log_id: string
          organization_id: string
          read_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          log_id: string
          organization_id: string
          read_at?: string
          user_id: string
        }
        Update: {
          log_id?: string
          organization_id?: string
          read_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "owner_alert_reads_log_id_fkey"
            columns: ["log_id"]
            isOneToOne: false
            referencedRelation: "owner_push_log"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "owner_alert_reads_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "owner_alert_reads_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      owner_alert_settings: {
        Row: {
          cashier_enabled: boolean
          cashier_every_hours: number
          day_end_enabled: boolean
          day_end_time: string
          enabled: boolean
          invoice_min_amount: number
          invoice_mode: string
          low_stock_enabled: boolean
          low_stock_threshold: number
          low_stock_times: string[]
          organization_id: string
          salesman_summary_enabled: boolean
          shop_close: string
          shop_open: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          cashier_enabled?: boolean
          cashier_every_hours?: number
          day_end_enabled?: boolean
          day_end_time?: string
          enabled?: boolean
          invoice_min_amount?: number
          invoice_mode?: string
          low_stock_enabled?: boolean
          low_stock_threshold?: number
          low_stock_times?: string[]
          organization_id: string
          salesman_summary_enabled?: boolean
          shop_close?: string
          shop_open?: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          cashier_enabled?: boolean
          cashier_every_hours?: number
          day_end_enabled?: boolean
          day_end_time?: string
          enabled?: boolean
          invoice_min_amount?: number
          invoice_mode?: string
          low_stock_enabled?: boolean
          low_stock_threshold?: number
          low_stock_times?: string[]
          organization_id?: string
          salesman_summary_enabled?: boolean
          shop_close?: string
          shop_open?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "owner_alert_settings_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "owner_alert_settings_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      owner_push_devices: {
        Row: {
          created_at: string
          device_label: string | null
          fcm_token: string
          id: string
          inactive_reason: string | null
          last_seen_at: string
          organization_id: string
          platform: string
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          device_label?: string | null
          fcm_token: string
          id?: string
          inactive_reason?: string | null
          last_seen_at?: string
          organization_id: string
          platform?: string
          status?: string
          user_id: string
        }
        Update: {
          created_at?: string
          device_label?: string | null
          fcm_token?: string
          id?: string
          inactive_reason?: string | null
          last_seen_at?: string
          organization_id?: string
          platform?: string
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "owner_push_devices_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "owner_push_devices_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      owner_push_log: {
        Row: {
          body: string | null
          created_at: string
          data: Json | null
          failed_count: number
          id: string
          kind: string
          organization_id: string
          ref: string
          sent_count: number
          title: string | null
        }
        ComputedFields: never
        Insert: {
          body?: string | null
          created_at?: string
          data?: Json | null
          failed_count?: number
          id?: string
          kind: string
          organization_id: string
          ref: string
          sent_count?: number
          title?: string | null
        }
        Update: {
          body?: string | null
          created_at?: string
          data?: Json | null
          failed_count?: number
          id?: string
          kind?: string
          organization_id?: string
          ref?: string
          sent_count?: number
          title?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "owner_push_log_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "owner_push_log_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      payment_gateway_secrets: {
        Row: {
          created_at: string
          id: string
          organization_id: string
          phonepe_salt_index: string
          phonepe_salt_key: string | null
          razorpay_key_secret: string | null
          razorpay_webhook_secret: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          organization_id: string
          phonepe_salt_index?: string
          phonepe_salt_key?: string | null
          razorpay_key_secret?: string | null
          razorpay_webhook_secret?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          organization_id?: string
          phonepe_salt_index?: string
          phonepe_salt_key?: string | null
          razorpay_key_secret?: string | null
          razorpay_webhook_secret?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "payment_gateway_secrets_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_gateway_secrets_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      payment_gateway_settings: {
        Row: {
          active_gateway: string
          created_at: string | null
          id: string
          organization_id: string
          phonepe_enabled: boolean | null
          phonepe_environment: string
          phonepe_merchant_id: string | null
          razorpay_enabled: boolean | null
          razorpay_environment: string
          razorpay_key_id: string | null
          updated_at: string | null
          upi_business_name: string | null
          upi_id: string | null
        }
        ComputedFields: never
        Insert: {
          active_gateway?: string
          created_at?: string | null
          id?: string
          organization_id: string
          phonepe_enabled?: boolean | null
          phonepe_environment?: string
          phonepe_merchant_id?: string | null
          razorpay_enabled?: boolean | null
          razorpay_environment?: string
          razorpay_key_id?: string | null
          updated_at?: string | null
          upi_business_name?: string | null
          upi_id?: string | null
        }
        Update: {
          active_gateway?: string
          created_at?: string | null
          id?: string
          organization_id?: string
          phonepe_enabled?: boolean | null
          phonepe_environment?: string
          phonepe_merchant_id?: string | null
          razorpay_enabled?: boolean | null
          razorpay_environment?: string
          razorpay_key_id?: string | null
          updated_at?: string | null
          upi_business_name?: string | null
          upi_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payment_gateway_settings_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_gateway_settings_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      payment_links: {
        Row: {
          amount: number
          created_at: string | null
          created_by: string | null
          customer_id: string | null
          customer_name: string
          customer_phone: string | null
          gateway: string
          gateway_link_id: string | null
          gateway_payment_id: string | null
          id: string
          invoice_number: string | null
          legacy_invoice_id: string | null
          organization_id: string
          paid_at: string | null
          payment_url: string | null
          sale_id: string | null
          status: string
          updated_at: string | null
          website_order_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string | null
          created_by?: string | null
          customer_id?: string | null
          customer_name: string
          customer_phone?: string | null
          gateway: string
          gateway_link_id?: string | null
          gateway_payment_id?: string | null
          id?: string
          invoice_number?: string | null
          legacy_invoice_id?: string | null
          organization_id: string
          paid_at?: string | null
          payment_url?: string | null
          sale_id?: string | null
          status?: string
          updated_at?: string | null
          website_order_id?: string | null
        }
        Update: {
          amount?: number
          created_at?: string | null
          created_by?: string | null
          customer_id?: string | null
          customer_name?: string
          customer_phone?: string | null
          gateway?: string
          gateway_link_id?: string | null
          gateway_payment_id?: string | null
          id?: string
          invoice_number?: string | null
          legacy_invoice_id?: string | null
          organization_id?: string
          paid_at?: string | null
          payment_url?: string | null
          sale_id?: string | null
          status?: string
          updated_at?: string | null
          website_order_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payment_links_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_links_legacy_invoice_id_fkey"
            columns: ["legacy_invoice_id"]
            isOneToOne: false
            referencedRelation: "legacy_invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_links_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_links_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "payment_links_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_links_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales_with_customer"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_links_website_order_id_fkey"
            columns: ["website_order_id"]
            isOneToOne: false
            referencedRelation: "website_enquiries"
            referencedColumns: ["id"]
          },
        ]
      }
      pdc_cheques: {
        Row: {
          amount: number
          bank_name: string | null
          bounce_reason: string | null
          bounced_at: string | null
          cheque_date: string
          cheque_number: string
          cleared_at: string | null
          cleared_voucher_number: string | null
          created_at: string
          created_by: string | null
          customer_id: string
          deposited_at: string | null
          id: string
          notes: string | null
          organization_id: string
          received_by_name: string | null
          received_date: string
          source: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          bank_name?: string | null
          bounce_reason?: string | null
          bounced_at?: string | null
          cheque_date: string
          cheque_number: string
          cleared_at?: string | null
          cleared_voucher_number?: string | null
          created_at?: string
          created_by?: string | null
          customer_id: string
          deposited_at?: string | null
          id?: string
          notes?: string | null
          organization_id: string
          received_by_name?: string | null
          received_date?: string
          source?: string
          status?: string
          updated_at?: string
        }
        Update: {
          amount?: number
          bank_name?: string | null
          bounce_reason?: string | null
          bounced_at?: string | null
          cheque_date?: string
          cheque_number?: string
          cleared_at?: string | null
          cleared_voucher_number?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string
          deposited_at?: string | null
          id?: string
          notes?: string | null
          organization_id?: string
          received_by_name?: string | null
          received_date?: string
          source?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "pdc_cheques_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pdc_cheques_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pdc_cheques_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      pine_labs_secrets: {
        Row: {
          organization_id: string
          security_token: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          organization_id: string
          security_token?: string | null
          updated_at?: string
        }
        Update: {
          organization_id?: string
          security_token?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "pine_labs_secrets_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pine_labs_secrets_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      pine_labs_settings: {
        Row: {
          auto_cancel_minutes: number
          client_id: string | null
          enabled: boolean
          environment: string
          merchant_id: string | null
          organization_id: string
          store_id: string | null
          terminals: NonNullable<Json>
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          auto_cancel_minutes?: number
          client_id?: string | null
          enabled?: boolean
          environment?: string
          merchant_id?: string | null
          organization_id: string
          store_id?: string | null
          terminals?: NonNullable<Json>
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          auto_cancel_minutes?: number
          client_id?: string | null
          enabled?: boolean
          environment?: string
          merchant_id?: string | null
          organization_id?: string
          store_id?: string | null
          terminals?: NonNullable<Json>
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "pine_labs_settings_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pine_labs_settings_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      pine_labs_transactions: {
        Row: {
          acquirer_name: string | null
          amount: number
          approval_code: string | null
          batch_number: string | null
          card_number: string | null
          card_type: string | null
          client_id: string | null
          counter_name: string | null
          created_at: string
          created_by: string | null
          environment: string
          id: string
          invoice_number: string | null
          mid: string | null
          organization_id: string
          payment_mode: string | null
          ptrn: number | null
          requested_mode: string
          response_code: number | null
          response_message: string | null
          rrn: string | null
          sale_id: string | null
          sale_number: string | null
          sequence_number: number
          status: string
          store_id: string | null
          tid: string | null
          transaction_data: Json | null
          transaction_number: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          acquirer_name?: string | null
          amount: number
          approval_code?: string | null
          batch_number?: string | null
          card_number?: string | null
          card_type?: string | null
          client_id?: string | null
          counter_name?: string | null
          created_at?: string
          created_by?: string | null
          environment: string
          id?: string
          invoice_number?: string | null
          mid?: string | null
          organization_id: string
          payment_mode?: string | null
          ptrn?: number | null
          requested_mode: string
          response_code?: number | null
          response_message?: string | null
          rrn?: string | null
          sale_id?: string | null
          sale_number?: string | null
          sequence_number?: number
          status?: string
          store_id?: string | null
          tid?: string | null
          transaction_data?: Json | null
          transaction_number: string
          updated_at?: string
        }
        Update: {
          acquirer_name?: string | null
          amount?: number
          approval_code?: string | null
          batch_number?: string | null
          card_number?: string | null
          card_type?: string | null
          client_id?: string | null
          counter_name?: string | null
          created_at?: string
          created_by?: string | null
          environment?: string
          id?: string
          invoice_number?: string | null
          mid?: string | null
          organization_id?: string
          payment_mode?: string | null
          ptrn?: number | null
          requested_mode?: string
          response_code?: number | null
          response_message?: string | null
          rrn?: string | null
          sale_id?: string | null
          sale_number?: string | null
          sequence_number?: number
          status?: string
          store_id?: string | null
          tid?: string | null
          transaction_data?: Json | null
          transaction_number?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "pine_labs_transactions_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pine_labs_transactions_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "pine_labs_transactions_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pine_labs_transactions_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales_with_customer"
            referencedColumns: ["id"]
          },
        ]
      }
      planner_entries: {
        Row: {
          amount: number | null
          assigned_employee_ids: string[]
          bank_name: string | null
          cheque_number: string | null
          cheque_status: string | null
          created_at: string
          created_by: string | null
          customer_id: string | null
          deleted_at: string | null
          done_at: string | null
          done_by: string | null
          entry_date: string
          entry_time: string | null
          entry_type: string
          id: string
          notes: string | null
          organization_id: string
          party_name: string | null
          priority: string
          repeat_anchor: string | null
          repeat_every: number
          repeat_from: string | null
          repeat_unit: string | null
          repeat_until: string | null
          series_id: string | null
          status: string
          supplier_id: string | null
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount?: number | null
          assigned_employee_ids?: string[]
          bank_name?: string | null
          cheque_number?: string | null
          cheque_status?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          deleted_at?: string | null
          done_at?: string | null
          done_by?: string | null
          entry_date: string
          entry_time?: string | null
          entry_type?: string
          id?: string
          notes?: string | null
          organization_id: string
          party_name?: string | null
          priority?: string
          repeat_anchor?: string | null
          repeat_every?: number
          repeat_from?: string | null
          repeat_unit?: string | null
          repeat_until?: string | null
          series_id?: string | null
          status?: string
          supplier_id?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          amount?: number | null
          assigned_employee_ids?: string[]
          bank_name?: string | null
          cheque_number?: string | null
          cheque_status?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          deleted_at?: string | null
          done_at?: string | null
          done_by?: string | null
          entry_date?: string
          entry_time?: string | null
          entry_type?: string
          id?: string
          notes?: string | null
          organization_id?: string
          party_name?: string | null
          priority?: string
          repeat_anchor?: string | null
          repeat_every?: number
          repeat_from?: string | null
          repeat_unit?: string | null
          repeat_until?: string | null
          series_id?: string | null
          status?: string
          supplier_id?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "planner_entries_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "planner_entries_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "planner_entries_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "planner_entries_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      platform_settings: {
        Row: {
          created_at: string | null
          id: string
          setting_key: string
          setting_value: Json | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          id?: string
          setting_key: string
          setting_value?: Json | null
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          id?: string
          setting_key?: string
          setting_value?: Json | null
          updated_at?: string | null
        }
        Relationships: []
      }
      portal_sessions: {
        Row: {
          created_at: string | null
          customer_id: string
          expires_at: string
          id: string
          organization_id: string
          session_token: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          customer_id: string
          expires_at: string
          id?: string
          organization_id: string
          session_token: string
        }
        Update: {
          created_at?: string | null
          customer_id?: string
          expires_at?: string
          id?: string
          organization_id?: string
          session_token?: string
        }
        Relationships: [
          {
            foreignKeyName: "portal_sessions_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "portal_sessions_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "portal_sessions_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      pos_shifts: {
        Row: {
          cashier_name: string | null
          closed_at: string | null
          closed_by: string | null
          closing_cash: number | null
          counter_name: string
          created_at: string
          denominations: Json | null
          difference: number | null
          expected_cash: number | null
          id: string
          notes: string | null
          opened_at: string
          opening_cash: number
          organization_id: string
          status: string
          totals: Json | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          cashier_name?: string | null
          closed_at?: string | null
          closed_by?: string | null
          closing_cash?: number | null
          counter_name: string
          created_at?: string
          denominations?: Json | null
          difference?: number | null
          expected_cash?: number | null
          id?: string
          notes?: string | null
          opened_at?: string
          opening_cash?: number
          organization_id: string
          status?: string
          totals?: Json | null
          updated_at?: string
          user_id?: string
        }
        Update: {
          cashier_name?: string | null
          closed_at?: string | null
          closed_by?: string | null
          closing_cash?: number | null
          counter_name?: string
          created_at?: string
          denominations?: Json | null
          difference?: number | null
          expected_cash?: number | null
          id?: string
          notes?: string | null
          opened_at?: string
          opening_cash?: number
          organization_id?: string
          status?: string
          totals?: Json | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "pos_shifts_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pos_shifts_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      printer_presets: {
        Row: {
          a4_cols: number | null
          a4_rows: number | null
          created_at: string | null
          h_gap: number
          id: string
          is_default: boolean | null
          label_config: Json | null
          label_height: number
          label_width: number
          name: string
          organization_id: string
          print_mode: string | null
          thermal_cols: number | null
          updated_at: string | null
          v_gap: number
          x_offset: number
          y_offset: number
        }
        ComputedFields: never
        Insert: {
          a4_cols?: number | null
          a4_rows?: number | null
          created_at?: string | null
          h_gap?: number
          id?: string
          is_default?: boolean | null
          label_config?: Json | null
          label_height?: number
          label_width?: number
          name: string
          organization_id: string
          print_mode?: string | null
          thermal_cols?: number | null
          updated_at?: string | null
          v_gap?: number
          x_offset?: number
          y_offset?: number
        }
        Update: {
          a4_cols?: number | null
          a4_rows?: number | null
          created_at?: string | null
          h_gap?: number
          id?: string
          is_default?: boolean | null
          label_config?: Json | null
          label_height?: number
          label_width?: number
          name?: string
          organization_id?: string
          print_mode?: string | null
          thermal_cols?: number | null
          updated_at?: string | null
          v_gap?: number
          x_offset?: number
          y_offset?: number
        }
        Relationships: [
          {
            foreignKeyName: "printer_presets_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "printer_presets_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      printer_presets_backup: {
        Row: {
          a4_cols: number | null
          a4_rows: number | null
          backed_up_at: string
          backup_id: string
          h_gap: number | null
          is_default: boolean | null
          label_config: Json | null
          label_height: number | null
          label_width: number | null
          name: string | null
          note: string | null
          org_name: string | null
          organization_id: string | null
          preset_id: string | null
          print_mode: string | null
          thermal_cols: number | null
          v_gap: number | null
          x_offset: number | null
          y_offset: number | null
        }
        ComputedFields: never
        Insert: {
          a4_cols?: number | null
          a4_rows?: number | null
          backed_up_at?: string
          backup_id?: string
          h_gap?: number | null
          is_default?: boolean | null
          label_config?: Json | null
          label_height?: number | null
          label_width?: number | null
          name?: string | null
          note?: string | null
          org_name?: string | null
          organization_id?: string | null
          preset_id?: string | null
          print_mode?: string | null
          thermal_cols?: number | null
          v_gap?: number | null
          x_offset?: number | null
          y_offset?: number | null
        }
        Update: {
          a4_cols?: number | null
          a4_rows?: number | null
          backed_up_at?: string
          backup_id?: string
          h_gap?: number | null
          is_default?: boolean | null
          label_config?: Json | null
          label_height?: number | null
          label_width?: number | null
          name?: string | null
          note?: string | null
          org_name?: string | null
          organization_id?: string | null
          preset_id?: string | null
          print_mode?: string | null
          thermal_cols?: number | null
          v_gap?: number | null
          x_offset?: number | null
          y_offset?: number | null
        }
        Relationships: []
      }
      product_attribute_values: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          kind: string
          organization_id: string
          value: string
          value_key: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          kind: string
          organization_id: string
          value: string
          value_key?: never
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          kind?: string
          organization_id?: string
          value?: string
          value_key?: never
        }
        Relationships: [
          {
            foreignKeyName: "product_attribute_values_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_attribute_values_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      product_color_images: {
        Row: {
          color: string
          created_at: string
          id: string
          image_url: string
          organization_id: string
          product_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          color?: string
          created_at?: string
          id?: string
          image_url: string
          organization_id: string
          product_id: string
          updated_at?: string
        }
        Update: {
          color?: string
          created_at?: string
          id?: string
          image_url?: string
          organization_id?: string
          product_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_color_images_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_color_images_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "product_color_images_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      product_images: {
        Row: {
          created_at: string
          display_order: number
          id: string
          image_url: string
          organization_id: string
          product_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          display_order?: number
          id?: string
          image_url: string
          organization_id: string
          product_id: string
        }
        Update: {
          created_at?: string
          display_order?: number
          id?: string
          image_url?: string
          organization_id?: string
          product_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_images_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_images_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "product_images_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      product_variants: {
        Row: {
          active: boolean | null
          barcode: string | null
          barcode_source: string
          color: string | null
          created_at: string | null
          current_stock: number | null
          deleted_at: string | null
          deleted_by: string | null
          group_stock_key: string | null
          id: string
          is_dc_product: boolean | null
          last_purchase_date: string | null
          last_purchase_mrp: number | null
          last_purchase_pur_price: number | null
          last_purchase_sale_price: number | null
          mrp: number | null
          opening_qty: number | null
          organization_id: string
          pack_pcs: number | null
          product_id: string
          pur_price: number | null
          sale_price: number | null
          size: string
          stock_qty: number
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean | null
          barcode?: string | null
          barcode_source?: string
          color?: string | null
          created_at?: string | null
          current_stock?: number | null
          deleted_at?: string | null
          deleted_by?: string | null
          group_stock_key?: string | null
          id?: string
          is_dc_product?: boolean | null
          last_purchase_date?: string | null
          last_purchase_mrp?: number | null
          last_purchase_pur_price?: number | null
          last_purchase_sale_price?: number | null
          mrp?: number | null
          opening_qty?: number | null
          organization_id: string
          pack_pcs?: number | null
          product_id: string
          pur_price?: number | null
          sale_price?: number | null
          size: string
          stock_qty?: number
          updated_at?: string | null
        }
        Update: {
          active?: boolean | null
          barcode?: string | null
          barcode_source?: string
          color?: string | null
          created_at?: string | null
          current_stock?: number | null
          deleted_at?: string | null
          deleted_by?: string | null
          group_stock_key?: string | null
          id?: string
          is_dc_product?: boolean | null
          last_purchase_date?: string | null
          last_purchase_mrp?: number | null
          last_purchase_pur_price?: number | null
          last_purchase_sale_price?: number | null
          mrp?: number | null
          opening_qty?: number | null
          organization_id?: string
          pack_pcs?: number | null
          product_id?: string
          pur_price?: number | null
          sale_price?: number | null
          size?: string
          stock_qty?: number
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "product_variants_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_variants_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "product_variants_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      products: {
        Row: {
          alt_uom: string | null
          alt_uom_factor: number | null
          brand: string | null
          category: string | null
          color: string | null
          created_at: string | null
          created_in_purchase: boolean
          default_pur_price: number | null
          default_sale_price: number | null
          deleted_at: string | null
          deleted_by: string | null
          gst_per: number | null
          hsn_code: string | null
          id: string
          image_url: string | null
          markdown_percent: number | null
          organization_id: string
          pricing_sale_disc_percent: number | null
          product_name: string
          product_type: string
          purchase_discount_type: string | null
          purchase_discount_value: number | null
          purchase_gst_percent: number | null
          reorder_level: number | null
          requires_imei: boolean
          sale_discount_type: string | null
          sale_discount_value: number | null
          sale_gst_percent: number | null
          size_group_id: string | null
          status: string | null
          style: string | null
          uom: string
          updated_at: string | null
          user_cancelled_at: string | null
        }
        ComputedFields: never
        Insert: {
          alt_uom?: string | null
          alt_uom_factor?: number | null
          brand?: string | null
          category?: string | null
          color?: string | null
          created_at?: string | null
          created_in_purchase?: boolean
          default_pur_price?: number | null
          default_sale_price?: number | null
          deleted_at?: string | null
          deleted_by?: string | null
          gst_per?: number | null
          hsn_code?: string | null
          id?: string
          image_url?: string | null
          markdown_percent?: number | null
          organization_id: string
          pricing_sale_disc_percent?: number | null
          product_name: string
          product_type?: string
          purchase_discount_type?: string | null
          purchase_discount_value?: number | null
          purchase_gst_percent?: number | null
          reorder_level?: number | null
          requires_imei?: boolean
          sale_discount_type?: string | null
          sale_discount_value?: number | null
          sale_gst_percent?: number | null
          size_group_id?: string | null
          status?: string | null
          style?: string | null
          uom?: string
          updated_at?: string | null
          user_cancelled_at?: string | null
        }
        Update: {
          alt_uom?: string | null
          alt_uom_factor?: number | null
          brand?: string | null
          category?: string | null
          color?: string | null
          created_at?: string | null
          created_in_purchase?: boolean
          default_pur_price?: number | null
          default_sale_price?: number | null
          deleted_at?: string | null
          deleted_by?: string | null
          gst_per?: number | null
          hsn_code?: string | null
          id?: string
          image_url?: string | null
          markdown_percent?: number | null
          organization_id?: string
          pricing_sale_disc_percent?: number | null
          product_name?: string
          product_type?: string
          purchase_discount_type?: string | null
          purchase_discount_value?: number | null
          purchase_gst_percent?: number | null
          reorder_level?: number | null
          requires_imei?: boolean
          sale_discount_type?: string | null
          sale_discount_value?: number | null
          sale_gst_percent?: number | null
          size_group_id?: string | null
          status?: string | null
          style?: string | null
          uom?: string
          updated_at?: string | null
          user_cancelled_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "products_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "products_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "products_size_group_id_fkey"
            columns: ["size_group_id"]
            isOneToOne: false
            referencedRelation: "size_groups"
            referencedColumns: ["id"]
          },
        ]
      }
      promotion_history: {
        Row: {
          carry_forward_enabled: boolean
          created_at: string | null
          from_year_id: string
          from_year_name: string
          id: string
          organization_id: string
          promoted_by: string | null
          to_year_id: string
          to_year_name: string
          total_failed: number
          total_passed_out: number
          total_promoted: number
        }
        ComputedFields: never
        Insert: {
          carry_forward_enabled?: boolean
          created_at?: string | null
          from_year_id: string
          from_year_name: string
          id?: string
          organization_id: string
          promoted_by?: string | null
          to_year_id: string
          to_year_name: string
          total_failed?: number
          total_passed_out?: number
          total_promoted?: number
        }
        Update: {
          carry_forward_enabled?: boolean
          created_at?: string | null
          from_year_id?: string
          from_year_name?: string
          id?: string
          organization_id?: string
          promoted_by?: string | null
          to_year_id?: string
          to_year_name?: string
          total_failed?: number
          total_passed_out?: number
          total_promoted?: number
        }
        Relationships: [
          {
            foreignKeyName: "promotion_history_from_year_id_fkey"
            columns: ["from_year_id"]
            isOneToOne: false
            referencedRelation: "academic_years"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "promotion_history_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "promotion_history_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "promotion_history_to_year_id_fkey"
            columns: ["to_year_id"]
            isOneToOne: false
            referencedRelation: "academic_years"
            referencedColumns: ["id"]
          },
        ]
      }
      purchase_bills: {
        Row: {
          bill_date: string
          bill_entry_at: string | null
          bill_image_url: string | null
          cancelled_at: string | null
          cancelled_by: string | null
          cancelled_reason: string | null
          created_at: string
          created_by: string | null
          deleted_at: string | null
          deleted_by: string | null
          discount_amount: number | null
          gross_amount: number
          gst_amount: number
          id: string
          is_cancelled: boolean
          is_dc_purchase: boolean | null
          is_locked: boolean
          journal_error: string | null
          journal_status: string
          net_amount: number
          notes: string | null
          organization_id: string
          other_charges: number | null
          paid_amount: number | null
          payment_status: string | null
          round_off: number | null
          software_bill_no: string | null
          supplier_id: string | null
          supplier_inv_auto_generated: boolean
          supplier_invoice_no: string | null
          supplier_name: string
          total_items: number
          total_qty: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          bill_date?: string
          bill_entry_at?: string | null
          bill_image_url?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          cancelled_reason?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          discount_amount?: number | null
          gross_amount?: number
          gst_amount?: number
          id?: string
          is_cancelled?: boolean
          is_dc_purchase?: boolean | null
          is_locked?: boolean
          journal_error?: string | null
          journal_status?: string
          net_amount?: number
          notes?: string | null
          organization_id: string
          other_charges?: number | null
          paid_amount?: number | null
          payment_status?: string | null
          round_off?: number | null
          software_bill_no?: string | null
          supplier_id?: string | null
          supplier_inv_auto_generated?: boolean
          supplier_invoice_no?: string | null
          supplier_name: string
          total_items?: number
          total_qty?: number | null
          updated_at?: string
        }
        Update: {
          bill_date?: string
          bill_entry_at?: string | null
          bill_image_url?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          cancelled_reason?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          discount_amount?: number | null
          gross_amount?: number
          gst_amount?: number
          id?: string
          is_cancelled?: boolean
          is_dc_purchase?: boolean | null
          is_locked?: boolean
          journal_error?: string | null
          journal_status?: string
          net_amount?: number
          notes?: string | null
          organization_id?: string
          other_charges?: number | null
          paid_amount?: number | null
          payment_status?: string | null
          round_off?: number | null
          software_bill_no?: string | null
          supplier_id?: string | null
          supplier_inv_auto_generated?: boolean
          supplier_invoice_no?: string | null
          supplier_name?: string
          total_items?: number
          total_qty?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "purchase_bills_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_bills_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "purchase_bills_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      purchase_items: {
        Row: {
          barcode: string | null
          barcode_printed: boolean | null
          batch_no: string | null
          bill_id: string
          bill_number: string | null
          brand: string | null
          category: string | null
          color: string | null
          created_at: string
          deleted_at: string | null
          deleted_by: string | null
          expiry_date: string | null
          gst_per: number
          hsn_code: string | null
          id: string
          is_dc_item: boolean | null
          line_number: number
          line_total: number
          mfg_date: string | null
          mrp: number | null
          product_id: string
          product_name: string | null
          pur_price: number
          qty: number
          sale_price: number
          size: string
          sku_id: string | null
          style: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          barcode?: string | null
          barcode_printed?: boolean | null
          batch_no?: string | null
          bill_id: string
          bill_number?: string | null
          brand?: string | null
          category?: string | null
          color?: string | null
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          expiry_date?: string | null
          gst_per?: number
          hsn_code?: string | null
          id?: string
          is_dc_item?: boolean | null
          line_number?: number
          line_total?: number
          mfg_date?: string | null
          mrp?: number | null
          product_id: string
          product_name?: string | null
          pur_price?: number
          qty?: number
          sale_price?: number
          size: string
          sku_id?: string | null
          style?: string | null
          updated_at?: string
        }
        Update: {
          barcode?: string | null
          barcode_printed?: boolean | null
          batch_no?: string | null
          bill_id?: string
          bill_number?: string | null
          brand?: string | null
          category?: string | null
          color?: string | null
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          expiry_date?: string | null
          gst_per?: number
          hsn_code?: string | null
          id?: string
          is_dc_item?: boolean | null
          line_number?: number
          line_total?: number
          mfg_date?: string | null
          mrp?: number | null
          product_id?: string
          product_name?: string | null
          pur_price?: number
          qty?: number
          sale_price?: number
          size?: string
          sku_id?: string | null
          style?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "purchase_items_bill_id_fkey"
            columns: ["bill_id"]
            isOneToOne: false
            referencedRelation: "purchase_bills"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_items_bill_id_fkey"
            columns: ["bill_id"]
            isOneToOne: false
            referencedRelation: "supplier_bill_payment_voucher_drift"
            referencedColumns: ["bill_id"]
          },
          {
            foreignKeyName: "purchase_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_items_sku_id_fkey"
            columns: ["sku_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      purchase_order_items: {
        Row: {
          barcode: string | null
          color: string | null
          created_at: string
          deleted_at: string | null
          deleted_by: string | null
          discount_percent: number
          fulfilled_qty: number
          gst_percent: number
          hsn_code: string | null
          id: string
          line_total: number
          order_id: string
          order_qty: number
          pending_qty: number
          product_id: string
          product_name: string
          size: string
          unit_price: number
          variant_id: string | null
        }
        ComputedFields: never
        Insert: {
          barcode?: string | null
          color?: string | null
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          discount_percent?: number
          fulfilled_qty?: number
          gst_percent?: number
          hsn_code?: string | null
          id?: string
          line_total: number
          order_id: string
          order_qty: number
          pending_qty: number
          product_id: string
          product_name: string
          size: string
          unit_price: number
          variant_id?: string | null
        }
        Update: {
          barcode?: string | null
          color?: string | null
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          discount_percent?: number
          fulfilled_qty?: number
          gst_percent?: number
          hsn_code?: string | null
          id?: string
          line_total?: number
          order_id?: string
          order_qty?: number
          pending_qty?: number
          product_id?: string
          product_name?: string
          size?: string
          unit_price?: number
          variant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "purchase_order_items_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "purchase_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_order_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_order_items_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      purchase_orders: {
        Row: {
          created_at: string
          created_by: string | null
          deleted_at: string | null
          deleted_by: string | null
          discount_amount: number
          expected_delivery_date: string | null
          gross_amount: number
          gst_amount: number
          id: string
          net_amount: number
          notes: string | null
          order_date: string
          order_number: string
          organization_id: string
          other_charges: number
          round_off: number
          status: string
          supplier_address: string | null
          supplier_email: string | null
          supplier_gst: string | null
          supplier_id: string | null
          supplier_name: string
          supplier_phone: string | null
          tax_type: string | null
          terms_conditions: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          discount_amount?: number
          expected_delivery_date?: string | null
          gross_amount?: number
          gst_amount?: number
          id?: string
          net_amount?: number
          notes?: string | null
          order_date?: string
          order_number: string
          organization_id: string
          other_charges?: number
          round_off?: number
          status?: string
          supplier_address?: string | null
          supplier_email?: string | null
          supplier_gst?: string | null
          supplier_id?: string | null
          supplier_name?: string
          supplier_phone?: string | null
          tax_type?: string | null
          terms_conditions?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          discount_amount?: number
          expected_delivery_date?: string | null
          gross_amount?: number
          gst_amount?: number
          id?: string
          net_amount?: number
          notes?: string | null
          order_date?: string
          order_number?: string
          organization_id?: string
          other_charges?: number
          round_off?: number
          status?: string
          supplier_address?: string | null
          supplier_email?: string | null
          supplier_gst?: string | null
          supplier_id?: string | null
          supplier_name?: string
          supplier_phone?: string | null
          tax_type?: string | null
          terms_conditions?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "purchase_orders_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_orders_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "purchase_orders_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      purchase_photo_reads: {
        Row: {
          created_at: string
          id: string
          input_tokens: number | null
          line_count: number
          model: string | null
          ok: boolean
          organization_id: string
          output_tokens: number | null
          pages: number
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          input_tokens?: number | null
          line_count?: number
          model?: string | null
          ok?: boolean
          organization_id: string
          output_tokens?: number | null
          pages?: number
          user_id?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          input_tokens?: number | null
          line_count?: number
          model?: string | null
          ok?: boolean
          organization_id?: string
          output_tokens?: number | null
          pages?: number
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "purchase_photo_reads_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_photo_reads_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      purchase_return_items: {
        Row: {
          barcode: string | null
          color: string | null
          created_at: string
          deleted_at: string | null
          deleted_by: string | null
          gst_per: number
          hsn_code: string | null
          id: string
          is_dc: boolean
          line_total: number
          product_id: string
          pur_price: number
          qty: number
          return_id: string
          size: string
          sku_id: string
        }
        ComputedFields: never
        Insert: {
          barcode?: string | null
          color?: string | null
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          gst_per: number
          hsn_code?: string | null
          id?: string
          is_dc?: boolean
          line_total: number
          product_id: string
          pur_price: number
          qty: number
          return_id: string
          size: string
          sku_id: string
        }
        Update: {
          barcode?: string | null
          color?: string | null
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          gst_per?: number
          hsn_code?: string | null
          id?: string
          is_dc?: boolean
          line_total?: number
          product_id?: string
          pur_price?: number
          qty?: number
          return_id?: string
          size?: string
          sku_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "purchase_return_items_return_id_fkey"
            columns: ["return_id"]
            isOneToOne: false
            referencedRelation: "purchase_returns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_return_items_sku_id_fkey"
            columns: ["sku_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      purchase_returns: {
        Row: {
          created_at: string
          credit_available_balance: number | null
          credit_note_id: string | null
          credit_status: string | null
          deleted_at: string | null
          deleted_by: string | null
          discount_amount: number
          discount_percent: number
          gross_amount: number
          gst_amount: number
          id: string
          is_dc: boolean
          journal_error: string | null
          journal_status: string
          linked_bill_id: string | null
          manual_lines: Json | null
          net_amount: number
          notes: string | null
          organization_id: string
          original_bill_number: string | null
          payment_method: string | null
          return_date: string
          return_number: string | null
          supplier_id: string | null
          supplier_name: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          credit_available_balance?: number | null
          credit_note_id?: string | null
          credit_status?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          discount_amount?: number
          discount_percent?: number
          gross_amount?: number
          gst_amount?: number
          id?: string
          is_dc?: boolean
          journal_error?: string | null
          journal_status?: string
          linked_bill_id?: string | null
          manual_lines?: Json | null
          net_amount?: number
          notes?: string | null
          organization_id: string
          original_bill_number?: string | null
          payment_method?: string | null
          return_date?: string
          return_number?: string | null
          supplier_id?: string | null
          supplier_name: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          credit_available_balance?: number | null
          credit_note_id?: string | null
          credit_status?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          discount_amount?: number
          discount_percent?: number
          gross_amount?: number
          gst_amount?: number
          id?: string
          is_dc?: boolean
          journal_error?: string | null
          journal_status?: string
          linked_bill_id?: string | null
          manual_lines?: Json | null
          net_amount?: number
          notes?: string | null
          organization_id?: string
          original_bill_number?: string | null
          payment_method?: string | null
          return_date?: string
          return_number?: string | null
          supplier_id?: string | null
          supplier_name?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "purchase_returns_credit_note_id_fkey"
            columns: ["credit_note_id"]
            isOneToOne: false
            referencedRelation: "voucher_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_returns_linked_bill_id_fkey"
            columns: ["linked_bill_id"]
            isOneToOne: false
            referencedRelation: "purchase_bills"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_returns_linked_bill_id_fkey"
            columns: ["linked_bill_id"]
            isOneToOne: false
            referencedRelation: "supplier_bill_payment_voucher_drift"
            referencedColumns: ["bill_id"]
          },
          {
            foreignKeyName: "purchase_returns_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      push_campaigns: {
        Row: {
          body: string
          created_at: string
          created_by: string | null
          id: string
          image_url: string | null
          kind: string
          last_sent_offset: number
          offer_code: string | null
          organization_id: string
          product_ids: string[]
          sent_at: string | null
          status: string
          target: NonNullable<Json>
          title: string
          valid_till: string | null
          website_discount_flat: number | null
          website_discount_percent: number | null
          website_min_order: number | null
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          created_by?: string | null
          id?: string
          image_url?: string | null
          kind: string
          last_sent_offset?: number
          offer_code?: string | null
          organization_id: string
          product_ids?: string[]
          sent_at?: string | null
          status?: string
          target?: NonNullable<Json>
          title: string
          valid_till?: string | null
          website_discount_flat?: number | null
          website_discount_percent?: number | null
          website_min_order?: number | null
        }
        Update: {
          body?: string
          created_at?: string
          created_by?: string | null
          id?: string
          image_url?: string | null
          kind?: string
          last_sent_offset?: number
          offer_code?: string | null
          organization_id?: string
          product_ids?: string[]
          sent_at?: string | null
          status?: string
          target?: NonNullable<Json>
          title?: string
          valid_till?: string | null
          website_discount_flat?: number | null
          website_discount_percent?: number | null
          website_min_order?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "push_campaigns_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "push_campaigns_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      push_messages: {
        Row: {
          campaign_id: string | null
          created_at: string
          delivered_at: string | null
          dismissed_at: string | null
          error_code: string | null
          fcm_message_id: string | null
          id: string
          opened_at: string | null
          organization_id: string
          sale_id: string | null
          sent_at: string | null
          status: string
          subscription_id: string
        }
        ComputedFields: never
        Insert: {
          campaign_id?: string | null
          created_at?: string
          delivered_at?: string | null
          dismissed_at?: string | null
          error_code?: string | null
          fcm_message_id?: string | null
          id?: string
          opened_at?: string | null
          organization_id: string
          sale_id?: string | null
          sent_at?: string | null
          status?: string
          subscription_id: string
        }
        Update: {
          campaign_id?: string | null
          created_at?: string
          delivered_at?: string | null
          dismissed_at?: string | null
          error_code?: string | null
          fcm_message_id?: string | null
          id?: string
          opened_at?: string | null
          organization_id?: string
          sale_id?: string | null
          sent_at?: string | null
          status?: string
          subscription_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "push_messages_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "push_campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "push_messages_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "push_messages_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "push_messages_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "push_messages_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales_with_customer"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "push_messages_subscription_id_fkey"
            columns: ["subscription_id"]
            isOneToOne: false
            referencedRelation: "push_subscriptions"
            referencedColumns: ["id"]
          },
        ]
      }
      push_subscriptions: {
        Row: {
          confirmed_at: string | null
          created_at: string
          customer_id: string | null
          customer_phone_last10: string
          fcm_token: string
          id: string
          inactive_reason: string | null
          last_seen_at: string | null
          organization_id: string
          platform: string
          receives_invoices: boolean
          source: string
          status: string
        }
        ComputedFields: never
        Insert: {
          confirmed_at?: string | null
          created_at?: string
          customer_id?: string | null
          customer_phone_last10: string
          fcm_token: string
          id?: string
          inactive_reason?: string | null
          last_seen_at?: string | null
          organization_id: string
          platform: string
          receives_invoices?: boolean
          source: string
          status?: string
        }
        Update: {
          confirmed_at?: string | null
          created_at?: string
          customer_id?: string | null
          customer_phone_last10?: string
          fcm_token?: string
          id?: string
          inactive_reason?: string | null
          last_seen_at?: string | null
          organization_id?: string
          platform?: string
          receives_invoices?: boolean
          source?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "push_subscriptions_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "push_subscriptions_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "push_subscriptions_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      quotation_items: {
        Row: {
          barcode: string | null
          color: string | null
          created_at: string
          deleted_at: string | null
          deleted_by: string | null
          discount_percent: number
          gst_percent: number
          hsn_code: string | null
          id: string
          line_total: number
          mrp: number
          product_id: string
          product_name: string
          quantity: number
          quotation_id: string
          size: string
          unit_price: number
          variant_id: string
        }
        ComputedFields: never
        Insert: {
          barcode?: string | null
          color?: string | null
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          discount_percent?: number
          gst_percent?: number
          hsn_code?: string | null
          id?: string
          line_total: number
          mrp: number
          product_id: string
          product_name: string
          quantity: number
          quotation_id: string
          size: string
          unit_price: number
          variant_id: string
        }
        Update: {
          barcode?: string | null
          color?: string | null
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          discount_percent?: number
          gst_percent?: number
          hsn_code?: string | null
          id?: string
          line_total?: number
          mrp?: number
          product_id?: string
          product_name?: string
          quantity?: number
          quotation_id?: string
          size?: string
          unit_price?: number
          variant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "quotation_items_quotation_id_fkey"
            columns: ["quotation_id"]
            isOneToOne: false
            referencedRelation: "quotations"
            referencedColumns: ["id"]
          },
        ]
      }
      quotations: {
        Row: {
          created_at: string
          created_by: string | null
          customer_address: string | null
          customer_email: string | null
          customer_id: string | null
          customer_name: string
          customer_phone: string | null
          deleted_at: string | null
          deleted_by: string | null
          discount_amount: number
          flat_discount_amount: number
          flat_discount_percent: number
          follow_up_date: string | null
          gross_amount: number
          gst_amount: number
          id: string
          lead_id: string | null
          lost_reason: string | null
          net_amount: number
          notes: string | null
          organization_id: string
          quotation_date: string
          quotation_number: string
          revision_no: number | null
          round_off: number
          salesman: string | null
          shipping_address: string | null
          status: string
          tax_type: string | null
          terms_conditions: string | null
          updated_at: string
          valid_until: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          customer_address?: string | null
          customer_email?: string | null
          customer_id?: string | null
          customer_name?: string
          customer_phone?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          discount_amount?: number
          flat_discount_amount?: number
          flat_discount_percent?: number
          follow_up_date?: string | null
          gross_amount?: number
          gst_amount?: number
          id?: string
          lead_id?: string | null
          lost_reason?: string | null
          net_amount?: number
          notes?: string | null
          organization_id: string
          quotation_date?: string
          quotation_number: string
          revision_no?: number | null
          round_off?: number
          salesman?: string | null
          shipping_address?: string | null
          status?: string
          tax_type?: string | null
          terms_conditions?: string | null
          updated_at?: string
          valid_until?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          customer_address?: string | null
          customer_email?: string | null
          customer_id?: string | null
          customer_name?: string
          customer_phone?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          discount_amount?: number
          flat_discount_amount?: number
          flat_discount_percent?: number
          follow_up_date?: string | null
          gross_amount?: number
          gst_amount?: number
          id?: string
          lead_id?: string | null
          lost_reason?: string | null
          net_amount?: number
          notes?: string | null
          organization_id?: string
          quotation_date?: string
          quotation_number?: string
          revision_no?: number | null
          round_off?: number
          salesman?: string | null
          shipping_address?: string | null
          status?: string
          tax_type?: string | null
          terms_conditions?: string | null
          updated_at?: string
          valid_until?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "quotations_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quotations_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quotations_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quotations_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      repair_ks_receipt_reallocation_20260813: {
        Row: {
          id: string
          moved_at: string | null
          new_reference_id: string
          organization_id: string
          original_reference_id: string
          total_amount: number
          voucher_number: string
        }
        ComputedFields: never
        Insert: {
          id: string
          moved_at?: string | null
          new_reference_id: string
          organization_id: string
          original_reference_id: string
          total_amount: number
          voucher_number: string
        }
        Update: {
          id?: string
          moved_at?: string | null
          new_reference_id?: string
          organization_id?: string
          original_reference_id?: string
          total_amount?: number
          voucher_number?: string
        }
        Relationships: []
      }
      review_photo_folders: {
        Row: {
          created_at: string
          folder: string
          sale_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          folder?: string
          sale_id: string
        }
        Update: {
          created_at?: string
          folder?: string
          sale_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "review_photo_folders_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: true
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "review_photo_folders_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: true
            referencedRelation: "sales_with_customer"
            referencedColumns: ["id"]
          },
        ]
      }
      sale_financer_details: {
        Row: {
          bank_transfer_amount: number | null
          created_at: string | null
          down_payment: number | null
          down_payment_mode: string | null
          emi_amount: number | null
          finance_discount: number | null
          financer_name: string
          id: string
          loan_number: string | null
          organization_id: string
          sale_id: string
          tenure: number | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          bank_transfer_amount?: number | null
          created_at?: string | null
          down_payment?: number | null
          down_payment_mode?: string | null
          emi_amount?: number | null
          finance_discount?: number | null
          financer_name: string
          id?: string
          loan_number?: string | null
          organization_id: string
          sale_id: string
          tenure?: number | null
          updated_at?: string | null
        }
        Update: {
          bank_transfer_amount?: number | null
          created_at?: string | null
          down_payment?: number | null
          down_payment_mode?: string | null
          emi_amount?: number | null
          finance_discount?: number | null
          financer_name?: string
          id?: string
          loan_number?: string | null
          organization_id?: string
          sale_id?: string
          tenure?: number | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sale_financer_details_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_financer_details_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "sale_financer_details_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_financer_details_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales_with_customer"
            referencedColumns: ["id"]
          },
        ]
      }
      sale_items: {
        Row: {
          barcode: string | null
          color: string | null
          created_at: string
          deleted_at: string | null
          deleted_by: string | null
          discount_percent: number
          discount_share: number
          gst_percent: number
          hsn_code: string | null
          id: string
          is_dc_item: boolean | null
          item_notes: string | null
          line_total: number
          markdown_percent: number | null
          mrp: number
          net_after_discount: number
          organization_id: string
          per_qty_net_amount: number
          product_id: string
          product_name: string
          quantity: number
          round_off_share: number | null
          sale_id: string
          salesman: string | null
          size: string
          unit_price: number
          variant_id: string
        }
        ComputedFields: never
        Insert: {
          barcode?: string | null
          color?: string | null
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          discount_percent?: number
          discount_share?: number
          gst_percent?: number
          hsn_code?: string | null
          id?: string
          is_dc_item?: boolean | null
          item_notes?: string | null
          line_total: number
          markdown_percent?: number | null
          mrp: number
          net_after_discount?: number
          organization_id: string
          per_qty_net_amount?: number
          product_id: string
          product_name: string
          quantity: number
          round_off_share?: number | null
          sale_id: string
          salesman?: string | null
          size: string
          unit_price: number
          variant_id: string
        }
        Update: {
          barcode?: string | null
          color?: string | null
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          discount_percent?: number
          discount_share?: number
          gst_percent?: number
          hsn_code?: string | null
          id?: string
          is_dc_item?: boolean | null
          item_notes?: string | null
          line_total?: number
          markdown_percent?: number | null
          mrp?: number
          net_after_discount?: number
          organization_id?: string
          per_qty_net_amount?: number
          product_id?: string
          product_name?: string
          quantity?: number
          round_off_share?: number | null
          sale_id?: string
          salesman?: string | null
          size?: string
          unit_price?: number
          variant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "sale_items_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_items_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "sale_items_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_items_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales_with_customer"
            referencedColumns: ["id"]
          },
        ]
      }
      sale_number_sequence: {
        Row: {
          financial_year: string
          id: number
          next_sequence: number
          organization_id: string
          prefix: string
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          financial_year: string
          id?: number
          next_sequence?: number
          organization_id: string
          prefix?: string
          updated_at?: string | null
        }
        Update: {
          financial_year?: string
          id?: number
          next_sequence?: number
          organization_id?: string
          prefix?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sale_number_sequence_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_number_sequence_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      sale_order_bill_links: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          order_id: string
          organization_id: string
          qty: number
          released_at: string | null
          sale_id: string
          sale_order_item_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          order_id: string
          organization_id: string
          qty: number
          released_at?: string | null
          sale_id: string
          sale_order_item_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          order_id?: string
          organization_id?: string
          qty?: number
          released_at?: string | null
          sale_id?: string
          sale_order_item_id?: string
        }
        Relationships: []
      }
      sale_order_items: {
        Row: {
          barcode: string | null
          color: string | null
          created_at: string
          deleted_at: string | null
          deleted_by: string | null
          discount_percent: number
          fulfilled_qty: number
          gst_percent: number
          hsn_code: string | null
          id: string
          line_total: number
          mrp: number
          order_id: string
          order_qty: number
          pending_qty: number
          product_id: string
          product_name: string
          size: string
          unit_price: number
          uom: string | null
          variant_id: string | null
        }
        ComputedFields: never
        Insert: {
          barcode?: string | null
          color?: string | null
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          discount_percent?: number
          fulfilled_qty?: number
          gst_percent?: number
          hsn_code?: string | null
          id?: string
          line_total: number
          mrp: number
          order_id: string
          order_qty: number
          pending_qty: number
          product_id: string
          product_name: string
          size: string
          unit_price: number
          uom?: string | null
          variant_id?: string | null
        }
        Update: {
          barcode?: string | null
          color?: string | null
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          discount_percent?: number
          fulfilled_qty?: number
          gst_percent?: number
          hsn_code?: string | null
          id?: string
          line_total?: number
          mrp?: number
          order_id?: string
          order_qty?: number
          pending_qty?: number
          product_id?: string
          product_name?: string
          size?: string
          unit_price?: number
          uom?: string | null
          variant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sale_order_items_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "sale_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      sale_orders: {
        Row: {
          acceptance_status: string | null
          created_at: string
          created_by: string | null
          customer_accepted: boolean | null
          customer_address: string | null
          customer_email: string | null
          customer_id: string | null
          customer_name: string
          customer_phone: string | null
          customer_po_date: string | null
          customer_po_no: string | null
          deleted_at: string | null
          deleted_by: string | null
          delivered_at: string | null
          discount_amount: number
          dispatch_details: Json | null
          dispatch_staff: string | null
          dispatch_staff_id: string | null
          dispatch_started_at: string | null
          dispatch_status: string
          expected_delivery_date: string | null
          flat_discount_amount: number
          flat_discount_percent: number
          gross_amount: number
          gst_amount: number
          id: string
          invoice_format: string | null
          invoiced_at: string | null
          invoiced_sale_id: string | null
          invoiced_sale_number: string | null
          net_amount: number
          notes: string | null
          order_date: string
          order_number: string
          order_source: string | null
          organization_id: string
          quotation_id: string | null
          round_off: number
          salesman: string | null
          shipping_address: string | null
          status: string
          tax_type: string | null
          terms_conditions: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          acceptance_status?: string | null
          created_at?: string
          created_by?: string | null
          customer_accepted?: boolean | null
          customer_address?: string | null
          customer_email?: string | null
          customer_id?: string | null
          customer_name?: string
          customer_phone?: string | null
          customer_po_date?: string | null
          customer_po_no?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          delivered_at?: string | null
          discount_amount?: number
          dispatch_details?: Json | null
          dispatch_staff?: string | null
          dispatch_staff_id?: string | null
          dispatch_started_at?: string | null
          dispatch_status?: string
          expected_delivery_date?: string | null
          flat_discount_amount?: number
          flat_discount_percent?: number
          gross_amount?: number
          gst_amount?: number
          id?: string
          invoice_format?: string | null
          invoiced_at?: string | null
          invoiced_sale_id?: string | null
          invoiced_sale_number?: string | null
          net_amount?: number
          notes?: string | null
          order_date?: string
          order_number: string
          order_source?: string | null
          organization_id: string
          quotation_id?: string | null
          round_off?: number
          salesman?: string | null
          shipping_address?: string | null
          status?: string
          tax_type?: string | null
          terms_conditions?: string | null
          updated_at?: string
        }
        Update: {
          acceptance_status?: string | null
          created_at?: string
          created_by?: string | null
          customer_accepted?: boolean | null
          customer_address?: string | null
          customer_email?: string | null
          customer_id?: string | null
          customer_name?: string
          customer_phone?: string | null
          customer_po_date?: string | null
          customer_po_no?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          delivered_at?: string | null
          discount_amount?: number
          dispatch_details?: Json | null
          dispatch_staff?: string | null
          dispatch_staff_id?: string | null
          dispatch_started_at?: string | null
          dispatch_status?: string
          expected_delivery_date?: string | null
          flat_discount_amount?: number
          flat_discount_percent?: number
          gross_amount?: number
          gst_amount?: number
          id?: string
          invoice_format?: string | null
          invoiced_at?: string | null
          invoiced_sale_id?: string | null
          invoiced_sale_number?: string | null
          net_amount?: number
          notes?: string | null
          order_date?: string
          order_number?: string
          order_source?: string | null
          organization_id?: string
          quotation_id?: string | null
          round_off?: number
          salesman?: string | null
          shipping_address?: string | null
          status?: string
          tax_type?: string | null
          terms_conditions?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "sale_orders_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_orders_invoiced_sale_id_fkey"
            columns: ["invoiced_sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_orders_invoiced_sale_id_fkey"
            columns: ["invoiced_sale_id"]
            isOneToOne: false
            referencedRelation: "sales_with_customer"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_orders_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_orders_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "sale_orders_quotation_id_fkey"
            columns: ["quotation_id"]
            isOneToOne: false
            referencedRelation: "quotations"
            referencedColumns: ["id"]
          },
        ]
      }
      sale_return_invoice_allocations: {
        Row: {
          amount: number
          created_at: string
          id: string
          organization_id: string
          sale_id: string
          sale_return_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          id?: string
          organization_id: string
          sale_id: string
          sale_return_id: string
        }
        Update: {
          amount?: number
          created_at?: string
          id?: string
          organization_id?: string
          sale_id?: string
          sale_return_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "sale_return_invoice_allocations_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_return_invoice_allocations_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "sale_return_invoice_allocations_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_return_invoice_allocations_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales_with_customer"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_return_invoice_allocations_sale_return_id_fkey"
            columns: ["sale_return_id"]
            isOneToOne: false
            referencedRelation: "sale_returns"
            referencedColumns: ["id"]
          },
        ]
      }
      sale_return_items: {
        Row: {
          barcode: string | null
          color: string | null
          created_at: string
          deleted_at: string | null
          deleted_by: string | null
          discount_percent: number | null
          gst_percent: number
          hsn_code: string | null
          id: string
          is_dc_item: boolean | null
          line_total: number
          mrp: number | null
          price_before_discount: number | null
          product_id: string
          product_name: string
          quantity: number
          return_id: string
          size: string
          unit_price: number
          variant_id: string
        }
        ComputedFields: never
        Insert: {
          barcode?: string | null
          color?: string | null
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          discount_percent?: number | null
          gst_percent: number
          hsn_code?: string | null
          id?: string
          is_dc_item?: boolean | null
          line_total: number
          mrp?: number | null
          price_before_discount?: number | null
          product_id: string
          product_name: string
          quantity: number
          return_id: string
          size: string
          unit_price: number
          variant_id: string
        }
        Update: {
          barcode?: string | null
          color?: string | null
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          discount_percent?: number | null
          gst_percent?: number
          hsn_code?: string | null
          id?: string
          is_dc_item?: boolean | null
          line_total?: number
          mrp?: number | null
          price_before_discount?: number | null
          product_id?: string
          product_name?: string
          quantity?: number
          return_id?: string
          size?: string
          unit_price?: number
          variant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "sale_return_items_return_id_fkey"
            columns: ["return_id"]
            isOneToOne: false
            referencedRelation: "sale_returns"
            referencedColumns: ["id"]
          },
        ]
      }
      sale_returns: {
        Row: {
          ack_date: string | null
          ack_no: string | null
          created_at: string
          credit_available_balance: number | null
          credit_note_id: string | null
          credit_status: string | null
          customer_id: string | null
          customer_name: string
          deleted_at: string | null
          deleted_by: string | null
          einvoice_error: string | null
          einvoice_qr_code: string | null
          einvoice_status: string | null
          einvoice_test_mode: boolean | null
          gross_amount: number
          gst_amount: number
          id: string
          irn: string | null
          journal_error: string | null
          journal_status: string
          linked_sale_id: string | null
          manual_lines: Json | null
          net_amount: number
          notes: string | null
          organization_id: string
          original_sale_number: string | null
          payment_method: string | null
          refund_type: string
          return_date: string
          return_number: string | null
          signed_invoice: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          ack_date?: string | null
          ack_no?: string | null
          created_at?: string
          credit_available_balance?: number | null
          credit_note_id?: string | null
          credit_status?: string | null
          customer_id?: string | null
          customer_name: string
          deleted_at?: string | null
          deleted_by?: string | null
          einvoice_error?: string | null
          einvoice_qr_code?: string | null
          einvoice_status?: string | null
          einvoice_test_mode?: boolean | null
          gross_amount?: number
          gst_amount?: number
          id?: string
          irn?: string | null
          journal_error?: string | null
          journal_status?: string
          linked_sale_id?: string | null
          manual_lines?: Json | null
          net_amount?: number
          notes?: string | null
          organization_id: string
          original_sale_number?: string | null
          payment_method?: string | null
          refund_type?: string
          return_date?: string
          return_number?: string | null
          signed_invoice?: string | null
          updated_at?: string
        }
        Update: {
          ack_date?: string | null
          ack_no?: string | null
          created_at?: string
          credit_available_balance?: number | null
          credit_note_id?: string | null
          credit_status?: string | null
          customer_id?: string | null
          customer_name?: string
          deleted_at?: string | null
          deleted_by?: string | null
          einvoice_error?: string | null
          einvoice_qr_code?: string | null
          einvoice_status?: string | null
          einvoice_test_mode?: boolean | null
          gross_amount?: number
          gst_amount?: number
          id?: string
          irn?: string | null
          journal_error?: string | null
          journal_status?: string
          linked_sale_id?: string | null
          manual_lines?: Json | null
          net_amount?: number
          notes?: string | null
          organization_id?: string
          original_sale_number?: string | null
          payment_method?: string | null
          refund_type?: string
          return_date?: string
          return_number?: string | null
          signed_invoice?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "sale_returns_credit_note_id_fkey"
            columns: ["credit_note_id"]
            isOneToOne: false
            referencedRelation: "credit_notes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_returns_linked_sale_id_fkey"
            columns: ["linked_sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_returns_linked_sale_id_fkey"
            columns: ["linked_sale_id"]
            isOneToOne: false
            referencedRelation: "sales_with_customer"
            referencedColumns: ["id"]
          },
        ]
      }
      sales: {
        Row: {
          ack_date: string | null
          ack_no: string | null
          b2b_details: Json | null
          cancelled_at: string | null
          cancelled_by: string | null
          cancelled_reason: string | null
          card_amount: number | null
          cash_amount: number | null
          client_request_id: string | null
          created_at: string
          created_by: string | null
          credit_applied: number | null
          credit_note_amount: number | null
          credit_note_id: string | null
          customer_address: string | null
          customer_email: string | null
          customer_id: string | null
          customer_name: string
          customer_phone: string | null
          debit_note_details: Json | null
          deleted_at: string | null
          deleted_by: string | null
          delivered_at: string | null
          delivery_status: string | null
          discount_amount: number
          dispatch_staff: string | null
          dispatch_staff_id: string | null
          dispatch_started_at: string | null
          due_date: string | null
          einvoice_error: string | null
          einvoice_qr_code: string | null
          einvoice_status: string | null
          einvoice_test_mode: boolean | null
          finance_amount: number
          flat_discount_amount: number
          flat_discount_percent: number
          gross_amount: number
          held_cart_data: Json | null
          id: string
          invoice_type: string | null
          irn: string | null
          is_cancelled: boolean
          is_cod: boolean
          is_dc_bill: boolean
          journal_error: string | null
          journal_status: string
          legacy_paid_baseline: number
          net_amount: number
          notes: string | null
          organization_id: string
          other_charges: number | null
          paid_amount: number | null
          payment_date: string | null
          payment_method: string
          payment_status: string
          payment_term: string | null
          points_redeemed_amount: number | null
          pos_counter: string | null
          pos_shift_id: string | null
          print_firm: string | null
          refund_amount: number | null
          round_off: number
          sale_date: string
          sale_number: string
          sale_return_adjust: number | null
          sale_type: string
          salesman: string | null
          shipping_address: string | null
          shipping_instructions: string | null
          shop_name: string | null
          signed_invoice: string | null
          signed_qr_code: string | null
          tax_type: string
          terms_conditions: string | null
          total_qty: number | null
          updated_at: string
          upi_amount: number | null
        }
        ComputedFields: never
        Insert: {
          ack_date?: string | null
          ack_no?: string | null
          b2b_details?: Json | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          cancelled_reason?: string | null
          card_amount?: number | null
          cash_amount?: number | null
          client_request_id?: string | null
          created_at?: string
          created_by?: string | null
          credit_applied?: number | null
          credit_note_amount?: number | null
          credit_note_id?: string | null
          customer_address?: string | null
          customer_email?: string | null
          customer_id?: string | null
          customer_name?: string
          customer_phone?: string | null
          debit_note_details?: Json | null
          deleted_at?: string | null
          deleted_by?: string | null
          delivered_at?: string | null
          delivery_status?: string | null
          discount_amount?: number
          dispatch_staff?: string | null
          dispatch_staff_id?: string | null
          dispatch_started_at?: string | null
          due_date?: string | null
          einvoice_error?: string | null
          einvoice_qr_code?: string | null
          einvoice_status?: string | null
          einvoice_test_mode?: boolean | null
          finance_amount?: number
          flat_discount_amount?: number
          flat_discount_percent?: number
          gross_amount?: number
          held_cart_data?: Json | null
          id?: string
          invoice_type?: string | null
          irn?: string | null
          is_cancelled?: boolean
          is_cod?: boolean
          is_dc_bill?: boolean
          journal_error?: string | null
          journal_status?: string
          legacy_paid_baseline?: number
          net_amount?: number
          notes?: string | null
          organization_id: string
          other_charges?: number | null
          paid_amount?: number | null
          payment_date?: string | null
          payment_method: string
          payment_status?: string
          payment_term?: string | null
          points_redeemed_amount?: number | null
          pos_counter?: string | null
          pos_shift_id?: string | null
          print_firm?: string | null
          refund_amount?: number | null
          round_off?: number
          sale_date?: string
          sale_number: string
          sale_return_adjust?: number | null
          sale_type: string
          salesman?: string | null
          shipping_address?: string | null
          shipping_instructions?: string | null
          shop_name?: string | null
          signed_invoice?: string | null
          signed_qr_code?: string | null
          tax_type?: string
          terms_conditions?: string | null
          total_qty?: number | null
          updated_at?: string
          upi_amount?: number | null
        }
        Update: {
          ack_date?: string | null
          ack_no?: string | null
          b2b_details?: Json | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          cancelled_reason?: string | null
          card_amount?: number | null
          cash_amount?: number | null
          client_request_id?: string | null
          created_at?: string
          created_by?: string | null
          credit_applied?: number | null
          credit_note_amount?: number | null
          credit_note_id?: string | null
          customer_address?: string | null
          customer_email?: string | null
          customer_id?: string | null
          customer_name?: string
          customer_phone?: string | null
          debit_note_details?: Json | null
          deleted_at?: string | null
          deleted_by?: string | null
          delivered_at?: string | null
          delivery_status?: string | null
          discount_amount?: number
          dispatch_staff?: string | null
          dispatch_staff_id?: string | null
          dispatch_started_at?: string | null
          due_date?: string | null
          einvoice_error?: string | null
          einvoice_qr_code?: string | null
          einvoice_status?: string | null
          einvoice_test_mode?: boolean | null
          finance_amount?: number
          flat_discount_amount?: number
          flat_discount_percent?: number
          gross_amount?: number
          held_cart_data?: Json | null
          id?: string
          invoice_type?: string | null
          irn?: string | null
          is_cancelled?: boolean
          is_cod?: boolean
          is_dc_bill?: boolean
          journal_error?: string | null
          journal_status?: string
          legacy_paid_baseline?: number
          net_amount?: number
          notes?: string | null
          organization_id?: string
          other_charges?: number | null
          paid_amount?: number | null
          payment_date?: string | null
          payment_method?: string
          payment_status?: string
          payment_term?: string | null
          points_redeemed_amount?: number | null
          pos_counter?: string | null
          pos_shift_id?: string | null
          print_firm?: string | null
          refund_amount?: number | null
          round_off?: number
          sale_date?: string
          sale_number?: string
          sale_return_adjust?: number | null
          sale_type?: string
          salesman?: string | null
          shipping_address?: string | null
          shipping_instructions?: string | null
          shop_name?: string | null
          signed_invoice?: string | null
          signed_qr_code?: string | null
          tax_type?: string
          terms_conditions?: string | null
          total_qty?: number | null
          updated_at?: string
          upi_amount?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "sales_credit_note_id_fkey"
            columns: ["credit_note_id"]
            isOneToOne: false
            referencedRelation: "credit_notes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "sales_pos_shift_id_fkey"
            columns: ["pos_shift_id"]
            isOneToOne: false
            referencedRelation: "pos_shifts"
            referencedColumns: ["id"]
          },
        ]
      }
      salesman_commissions: {
        Row: {
          brand: string | null
          category: string | null
          commission_amount: number
          commission_percent: number
          created_at: string | null
          customer_name: string | null
          employee_id: string | null
          employee_name: string
          id: string
          notes: string | null
          organization_id: string
          paid_date: string | null
          paid_voucher_id: string | null
          payment_status: string | null
          product_id: string | null
          product_name: string | null
          rule_type: string | null
          sale_amount: number
          sale_date: string
          sale_id: string | null
          sale_number: string
          style: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          brand?: string | null
          category?: string | null
          commission_amount?: number
          commission_percent?: number
          created_at?: string | null
          customer_name?: string | null
          employee_id?: string | null
          employee_name: string
          id?: string
          notes?: string | null
          organization_id: string
          paid_date?: string | null
          paid_voucher_id?: string | null
          payment_status?: string | null
          product_id?: string | null
          product_name?: string | null
          rule_type?: string | null
          sale_amount?: number
          sale_date: string
          sale_id?: string | null
          sale_number: string
          style?: string | null
          updated_at?: string | null
        }
        Update: {
          brand?: string | null
          category?: string | null
          commission_amount?: number
          commission_percent?: number
          created_at?: string | null
          customer_name?: string | null
          employee_id?: string | null
          employee_name?: string
          id?: string
          notes?: string | null
          organization_id?: string
          paid_date?: string | null
          paid_voucher_id?: string | null
          payment_status?: string | null
          product_id?: string | null
          product_name?: string | null
          rule_type?: string | null
          sale_amount?: number
          sale_date?: string
          sale_id?: string | null
          sale_number?: string
          style?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "salesman_commissions_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "salesman_commissions_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "salesman_commissions_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "salesman_commissions_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "salesman_commissions_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales_with_customer"
            referencedColumns: ["id"]
          },
        ]
      }
      salesman_devices: {
        Row: {
          bound_at: string
          device_id: string
          device_label: string | null
          last_refused_at: string | null
          last_refused_label: string | null
          last_seen_at: string
          organization_id: string
          tracking_status: string | null
          tracking_status_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          bound_at?: string
          device_id: string
          device_label?: string | null
          last_refused_at?: string | null
          last_refused_label?: string | null
          last_seen_at?: string
          organization_id: string
          tracking_status?: string | null
          tracking_status_at?: string | null
          user_id: string
        }
        Update: {
          bound_at?: string
          device_id?: string
          device_label?: string | null
          last_refused_at?: string | null
          last_refused_label?: string | null
          last_seen_at?: string
          organization_id?: string
          tracking_status?: string | null
          tracking_status_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "salesman_devices_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "salesman_devices_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      salesman_extra_devices: {
        Row: {
          bound_at: string
          device_id: string
          device_label: string | null
          last_seen_at: string
          organization_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          bound_at?: string
          device_id: string
          device_label?: string | null
          last_seen_at?: string
          organization_id: string
          user_id: string
        }
        Update: {
          bound_at?: string
          device_id?: string
          device_label?: string | null
          last_seen_at?: string
          organization_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "salesman_extra_devices_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "salesman_extra_devices_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      salesman_locations: {
        Row: {
          accuracy_m: number | null
          created_at: string
          id: number
          lat: number
          lng: number
          organization_id: string
          recorded_at: string
          source: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          accuracy_m?: number | null
          created_at?: string
          id?: number
          lat: number
          lng: number
          organization_id: string
          recorded_at: string
          source?: string
          user_id: string
        }
        Update: {
          accuracy_m?: number | null
          created_at?: string
          id?: number
          lat?: number
          lng?: number
          organization_id?: string
          recorded_at?: string
          source?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "salesman_locations_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "salesman_locations_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      school_classes: {
        Row: {
          class_name: string
          created_at: string | null
          display_order: number | null
          id: string
          is_active: boolean | null
          organization_id: string
          section: string | null
        }
        ComputedFields: never
        Insert: {
          class_name: string
          created_at?: string | null
          display_order?: number | null
          id?: string
          is_active?: boolean | null
          organization_id: string
          section?: string | null
        }
        Update: {
          class_name?: string
          created_at?: string | null
          display_order?: number | null
          id?: string
          is_active?: boolean | null
          organization_id?: string
          section?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "school_classes_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "school_classes_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      scratch_jindal_file_26dec: {
        Row: {
          barcode: string
          file_qty: number | null
          part: number | null
          size: string | null
        }
        ComputedFields: never
        Insert: {
          barcode: string
          file_qty?: number | null
          part?: number | null
          size?: string | null
        }
        Update: {
          barcode?: string
          file_qty?: number | null
          part?: number | null
          size?: string | null
        }
        Relationships: []
      }
      security_guard_backup_20260927: {
        Row: {
          new_def: string
          old_def: string
          saved_at: string
          signature: string
        }
        ComputedFields: never
        Insert: {
          new_def: string
          old_def: string
          saved_at?: string
          signature: string
        }
        Update: {
          new_def?: string
          old_def?: string
          saved_at?: string
          signature?: string
        }
        Relationships: []
      }
      security_guard_backup_20261020: {
        Row: {
          action: string
          new_def: string | null
          old_def: string
          saved_at: string
          signature: string
        }
        ComputedFields: never
        Insert: {
          action: string
          new_def?: string | null
          old_def: string
          saved_at?: string
          signature: string
        }
        Update: {
          action?: string
          new_def?: string | null
          old_def?: string
          saved_at?: string
          signature?: string
        }
        Relationships: []
      }
      settings: {
        Row: {
          accounting_engine_enabled: boolean
          address: string | null
          auto_backup_enabled: boolean | null
          backup_email: string | null
          backup_retention_days: number | null
          bill_barcode_settings: Json | null
          books_closed_before_date: string | null
          business_name: string | null
          created_at: string | null
          dashboard_settings: Json | null
          email_id: string | null
          gst_number: string | null
          id: string
          last_auto_backup_at: string | null
          mobile_number: string | null
          organization_id: string
          owner_phone: string | null
          product_settings: Json | null
          purchase_settings: Json | null
          report_settings: Json | null
          sale_settings: Json | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          accounting_engine_enabled?: boolean
          address?: string | null
          auto_backup_enabled?: boolean | null
          backup_email?: string | null
          backup_retention_days?: number | null
          bill_barcode_settings?: Json | null
          books_closed_before_date?: string | null
          business_name?: string | null
          created_at?: string | null
          dashboard_settings?: Json | null
          email_id?: string | null
          gst_number?: string | null
          id?: string
          last_auto_backup_at?: string | null
          mobile_number?: string | null
          organization_id: string
          owner_phone?: string | null
          product_settings?: Json | null
          purchase_settings?: Json | null
          report_settings?: Json | null
          sale_settings?: Json | null
          updated_at?: string | null
        }
        Update: {
          accounting_engine_enabled?: boolean
          address?: string | null
          auto_backup_enabled?: boolean | null
          backup_email?: string | null
          backup_retention_days?: number | null
          bill_barcode_settings?: Json | null
          books_closed_before_date?: string | null
          business_name?: string | null
          created_at?: string | null
          dashboard_settings?: Json | null
          email_id?: string | null
          gst_number?: string | null
          id?: string
          last_auto_backup_at?: string | null
          mobile_number?: string | null
          organization_id?: string
          owner_phone?: string | null
          product_settings?: Json | null
          purchase_settings?: Json | null
          report_settings?: Json | null
          sale_settings?: Json | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "settings_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "settings_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      settlement_drift_log: {
        Row: {
          customer_id: string | null
          detected_at: string
          drift_amount: number | null
          drift_type: string
          id: string
          net_amount: number | null
          organization_id: string
          recorded_paid: number | null
          recorded_status: string | null
          resolution_note: string | null
          resolved_at: string | null
          resolved_by: string | null
          sale_id: string
          sale_number: string | null
          severity: string
          voucher_paid: number | null
        }
        ComputedFields: never
        Insert: {
          customer_id?: string | null
          detected_at?: string
          drift_amount?: number | null
          drift_type: string
          id?: string
          net_amount?: number | null
          organization_id: string
          recorded_paid?: number | null
          recorded_status?: string | null
          resolution_note?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          sale_id: string
          sale_number?: string | null
          severity: string
          voucher_paid?: number | null
        }
        Update: {
          customer_id?: string | null
          detected_at?: string
          drift_amount?: number | null
          drift_type?: string
          id?: string
          net_amount?: number | null
          organization_id?: string
          recorded_paid?: number | null
          recorded_status?: string | null
          resolution_note?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          sale_id?: string
          sale_number?: string | null
          severity?: string
          voucher_paid?: number | null
        }
        Relationships: []
      }
      shop_chat_links: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          org_a: string
          org_b: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          org_a: string
          org_b: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          org_a?: string
          org_b?: string
        }
        Relationships: [
          {
            foreignKeyName: "shop_chat_links_org_a_fkey"
            columns: ["org_a"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shop_chat_links_org_a_fkey"
            columns: ["org_a"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "shop_chat_links_org_b_fkey"
            columns: ["org_b"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shop_chat_links_org_b_fkey"
            columns: ["org_b"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      shop_chat_messages: {
        Row: {
          body: string
          created_at: string
          from_organization_id: string
          id: string
          read_at: string | null
          reply_to_id: string | null
          sender_name: string | null
          sender_user_id: string | null
          to_organization_id: string
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          from_organization_id: string
          id?: string
          read_at?: string | null
          reply_to_id?: string | null
          sender_name?: string | null
          sender_user_id?: string | null
          to_organization_id: string
        }
        Update: {
          body?: string
          created_at?: string
          from_organization_id?: string
          id?: string
          read_at?: string | null
          reply_to_id?: string | null
          sender_name?: string | null
          sender_user_id?: string | null
          to_organization_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "shop_chat_messages_from_organization_id_fkey"
            columns: ["from_organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shop_chat_messages_from_organization_id_fkey"
            columns: ["from_organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "shop_chat_messages_reply_to_id_fkey"
            columns: ["reply_to_id"]
            isOneToOne: false
            referencedRelation: "shop_chat_messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shop_chat_messages_to_organization_id_fkey"
            columns: ["to_organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shop_chat_messages_to_organization_id_fkey"
            columns: ["to_organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      size_groups: {
        Row: {
          created_at: string | null
          group_name: string
          id: string
          organization_id: string
          parts: Json | null
          sizes: NonNullable<Json>
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          group_name: string
          id?: string
          organization_id: string
          parts?: Json | null
          sizes?: NonNullable<Json>
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          group_name?: string
          id?: string
          organization_id?: string
          parts?: Json | null
          sizes?: NonNullable<Json>
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "size_groups_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "size_groups_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      sms_logs: {
        Row: {
          created_at: string | null
          created_by: string | null
          id: string
          message: string
          organization_id: string
          phone_number: string
          provider_response: Json | null
          reference_id: string | null
          reference_type: string | null
          status: string
          template_type: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          created_by?: string | null
          id?: string
          message: string
          organization_id: string
          phone_number: string
          provider_response?: Json | null
          reference_id?: string | null
          reference_type?: string | null
          status?: string
          template_type?: string | null
        }
        Update: {
          created_at?: string | null
          created_by?: string | null
          id?: string
          message?: string
          organization_id?: string
          phone_number?: string
          provider_response?: Json | null
          reference_id?: string | null
          reference_type?: string | null
          status?: string
          template_type?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sms_logs_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sms_logs_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      sms_settings: {
        Row: {
          created_at: string | null
          id: string
          is_active: boolean | null
          organization_id: string
          provider: string
          sender_id: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          id?: string
          is_active?: boolean | null
          organization_id: string
          provider?: string
          sender_id?: string | null
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          id?: string
          is_active?: boolean | null
          organization_id?: string
          provider?: string
          sender_id?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sms_settings_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sms_settings_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      sms_templates: {
        Row: {
          created_at: string | null
          dlt_template_id: string | null
          id: string
          is_active: boolean | null
          message_template: string
          organization_id: string
          template_name: string
          template_type: string
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          dlt_template_id?: string | null
          id?: string
          is_active?: boolean | null
          message_template: string
          organization_id: string
          template_name: string
          template_type: string
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          dlt_template_id?: string | null
          id?: string
          is_active?: boolean | null
          message_template?: string
          organization_id?: string
          template_name?: string
          template_type?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sms_templates_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sms_templates_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      spin_campaigns: {
        Row: {
          code_valid_days: number
          created_at: string
          enabled: boolean
          ends_on: string | null
          id: string
          link_valid_days: number
          min_bill_amount: number
          min_redeem_amount: number
          organization_id: string
          pos_only: boolean
          starts_on: string | null
          terms: string | null
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          code_valid_days?: number
          created_at?: string
          enabled?: boolean
          ends_on?: string | null
          id?: string
          link_valid_days?: number
          min_bill_amount?: number
          min_redeem_amount?: number
          organization_id: string
          pos_only?: boolean
          starts_on?: string | null
          terms?: string | null
          title?: string
          updated_at?: string
        }
        Update: {
          code_valid_days?: number
          created_at?: string
          enabled?: boolean
          ends_on?: string | null
          id?: string
          link_valid_days?: number
          min_bill_amount?: number
          min_redeem_amount?: number
          organization_id?: string
          pos_only?: boolean
          starts_on?: string | null
          terms?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "spin_campaigns_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "spin_campaigns_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      spin_prizes: {
        Row: {
          active: boolean
          campaign_id: string
          color: string | null
          created_at: string
          id: string
          label: string
          max_discount: number | null
          organization_id: string
          prize_type: string
          product_id: string | null
          sort_order: number
          stock_per_day: number | null
          stock_total: number | null
          value: number
          variant_id: string | null
          weight: number
          won_count: number
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          campaign_id: string
          color?: string | null
          created_at?: string
          id?: string
          label: string
          max_discount?: number | null
          organization_id: string
          prize_type: string
          product_id?: string | null
          sort_order?: number
          stock_per_day?: number | null
          stock_total?: number | null
          value?: number
          variant_id?: string | null
          weight?: number
          won_count?: number
        }
        Update: {
          active?: boolean
          campaign_id?: string
          color?: string | null
          created_at?: string
          id?: string
          label?: string
          max_discount?: number | null
          organization_id?: string
          prize_type?: string
          product_id?: string | null
          sort_order?: number
          stock_per_day?: number | null
          stock_total?: number | null
          value?: number
          variant_id?: string | null
          weight?: number
          won_count?: number
        }
        Relationships: [
          {
            foreignKeyName: "spin_prizes_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "spin_campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "spin_prizes_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "spin_prizes_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "spin_prizes_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "spin_prizes_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      spin_results: {
        Row: {
          campaign_id: string | null
          code: string | null
          created_at: string
          customer_id: string | null
          customer_name: string | null
          expires_at: string | null
          id: string
          max_discount: number | null
          min_redeem_amount: number
          organization_id: string
          prize_id: string | null
          prize_label: string
          prize_type: string
          prize_value: number
          product_id: string | null
          redeemed_at: string | null
          redeemed_sale_id: string | null
          sale_id: string
          sale_number: string | null
          status: string
          variant_id: string | null
        }
        ComputedFields: never
        Insert: {
          campaign_id?: string | null
          code?: string | null
          created_at?: string
          customer_id?: string | null
          customer_name?: string | null
          expires_at?: string | null
          id?: string
          max_discount?: number | null
          min_redeem_amount?: number
          organization_id: string
          prize_id?: string | null
          prize_label: string
          prize_type: string
          prize_value?: number
          product_id?: string | null
          redeemed_at?: string | null
          redeemed_sale_id?: string | null
          sale_id: string
          sale_number?: string | null
          status?: string
          variant_id?: string | null
        }
        Update: {
          campaign_id?: string | null
          code?: string | null
          created_at?: string
          customer_id?: string | null
          customer_name?: string | null
          expires_at?: string | null
          id?: string
          max_discount?: number | null
          min_redeem_amount?: number
          organization_id?: string
          prize_id?: string | null
          prize_label?: string
          prize_type?: string
          prize_value?: number
          product_id?: string | null
          redeemed_at?: string | null
          redeemed_sale_id?: string | null
          sale_id?: string
          sale_number?: string | null
          status?: string
          variant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "spin_results_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "spin_campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "spin_results_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "spin_results_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "spin_results_prize_id_fkey"
            columns: ["prize_id"]
            isOneToOne: false
            referencedRelation: "spin_prizes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "spin_results_redeemed_sale_id_fkey"
            columns: ["redeemed_sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "spin_results_redeemed_sale_id_fkey"
            columns: ["redeemed_sale_id"]
            isOneToOne: false
            referencedRelation: "sales_with_customer"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "spin_results_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: true
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "spin_results_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: true
            referencedRelation: "sales_with_customer"
            referencedColumns: ["id"]
          },
        ]
      }
      stock_alerts: {
        Row: {
          barcode: string | null
          calculated_stock_qty: number
          current_stock_qty: number
          detected_at: string
          discrepancy: number
          id: string
          organization_id: string
          product_name: string | null
          resolution_notes: string | null
          resolved_at: string | null
          resolved_by: string | null
          size: string | null
          variant_id: string
        }
        ComputedFields: never
        Insert: {
          barcode?: string | null
          calculated_stock_qty: number
          current_stock_qty: number
          detected_at?: string
          discrepancy: number
          id?: string
          organization_id: string
          product_name?: string | null
          resolution_notes?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          size?: string | null
          variant_id: string
        }
        Update: {
          barcode?: string | null
          calculated_stock_qty?: number
          current_stock_qty?: number
          detected_at?: string
          discrepancy?: number
          id?: string
          organization_id?: string
          product_name?: string | null
          resolution_notes?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          size?: string | null
          variant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "stock_alerts_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_alerts_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "stock_alerts_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      stock_drift_runs: {
        Row: {
          drift_units: number
          drift_variants: number
          duration_ms: number | null
          error: string | null
          id: string
          organization_id: string
          run_at: string
          top_drift: NonNullable<Json>
          variants_checked: number
        }
        ComputedFields: never
        Insert: {
          drift_units?: number
          drift_variants?: number
          duration_ms?: number | null
          error?: string | null
          id?: string
          organization_id: string
          run_at?: string
          top_drift?: NonNullable<Json>
          variants_checked?: number
        }
        Update: {
          drift_units?: number
          drift_variants?: number
          duration_ms?: number | null
          error?: string | null
          id?: string
          organization_id?: string
          run_at?: string
          top_drift?: NonNullable<Json>
          variants_checked?: number
        }
        Relationships: [
          {
            foreignKeyName: "stock_drift_runs_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_drift_runs_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      stock_movements: {
        Row: {
          bill_number: string | null
          created_at: string
          deleted_at: string | null
          id: string
          movement_type: string
          notes: string | null
          organization_id: string
          quantity: number
          reference_id: string | null
          user_id: string | null
          variant_id: string
        }
        ComputedFields: never
        Insert: {
          bill_number?: string | null
          created_at?: string
          deleted_at?: string | null
          id?: string
          movement_type: string
          notes?: string | null
          organization_id: string
          quantity: number
          reference_id?: string | null
          user_id?: string | null
          variant_id: string
        }
        Update: {
          bill_number?: string | null
          created_at?: string
          deleted_at?: string | null
          id?: string
          movement_type?: string
          notes?: string | null
          organization_id?: string
          quantity?: number
          reference_id?: string | null
          user_id?: string | null
          variant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "stock_movements_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_movements_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "stock_movements_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      stock_settlement_scans: {
        Row: {
          barcode: string | null
          counted_qty: number
          created_at: string | null
          id: string
          organization_id: string
          scanned_at: string
          scanned_by: string | null
          settled: boolean
          settlement_session_id: string
          stock_at_scan: number | null
          system_qty: number
          variant_id: string
        }
        ComputedFields: never
        Insert: {
          barcode?: string | null
          counted_qty?: number
          created_at?: string | null
          id?: string
          organization_id: string
          scanned_at?: string
          scanned_by?: string | null
          settled?: boolean
          settlement_session_id: string
          stock_at_scan?: number | null
          system_qty?: number
          variant_id: string
        }
        Update: {
          barcode?: string | null
          counted_qty?: number
          created_at?: string | null
          id?: string
          organization_id?: string
          scanned_at?: string
          scanned_by?: string | null
          settled?: boolean
          settlement_session_id?: string
          stock_at_scan?: number | null
          system_qty?: number
          variant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "stock_settlement_scans_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_settlement_scans_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "stock_settlement_scans_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      stock_settlement_zero_items: {
        Row: {
          created_at: string
          id: string
          organization_id: string
          prior_qty: number
          pur_price: number
          run_id: string
          variant_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          organization_id: string
          prior_qty: number
          pur_price?: number
          run_id: string
          variant_id: string
        }
        Update: {
          created_at?: string
          id?: string
          organization_id?: string
          prior_qty?: number
          pur_price?: number
          run_id?: string
          variant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "stock_settlement_zero_items_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_settlement_zero_items_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "stock_settlement_zero_items_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "stock_settlement_zero_runs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_settlement_zero_items_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      stock_settlement_zero_runs: {
        Row: {
          cost_value: number
          created_at: string
          created_by: string | null
          excluded_variant_ids: string[]
          id: string
          note: string | null
          organization_id: string
          reversed_at: string | null
          reversed_by: string | null
          settlement_session_id: string
          total_units: number
          variant_count: number
        }
        ComputedFields: never
        Insert: {
          cost_value?: number
          created_at?: string
          created_by?: string | null
          excluded_variant_ids?: string[]
          id?: string
          note?: string | null
          organization_id: string
          reversed_at?: string | null
          reversed_by?: string | null
          settlement_session_id: string
          total_units?: number
          variant_count?: number
        }
        Update: {
          cost_value?: number
          created_at?: string
          created_by?: string | null
          excluded_variant_ids?: string[]
          id?: string
          note?: string | null
          organization_id?: string
          reversed_at?: string | null
          reversed_by?: string | null
          settlement_session_id?: string
          total_units?: number
          variant_count?: number
        }
        Relationships: [
          {
            foreignKeyName: "stock_settlement_zero_runs_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_settlement_zero_runs_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      stock_transfer_items: {
        Row: {
          barcode: string | null
          color: string | null
          created_at: string
          created_in_destination: boolean
          from_variant_id: string
          id: string
          line_value: number
          product_name: string | null
          qty: number
          size: string | null
          to_variant_id: string | null
          transfer_id: string
          unit_cost: number
        }
        ComputedFields: never
        Insert: {
          barcode?: string | null
          color?: string | null
          created_at?: string
          created_in_destination?: boolean
          from_variant_id: string
          id?: string
          line_value?: number
          product_name?: string | null
          qty: number
          size?: string | null
          to_variant_id?: string | null
          transfer_id: string
          unit_cost?: number
        }
        Update: {
          barcode?: string | null
          color?: string | null
          created_at?: string
          created_in_destination?: boolean
          from_variant_id?: string
          id?: string
          line_value?: number
          product_name?: string | null
          qty?: number
          size?: string | null
          to_variant_id?: string | null
          transfer_id?: string
          unit_cost?: number
        }
        Relationships: [
          {
            foreignKeyName: "stock_transfer_items_from_variant_id_fkey"
            columns: ["from_variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_transfer_items_to_variant_id_fkey"
            columns: ["to_variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_transfer_items_transfer_id_fkey"
            columns: ["transfer_id"]
            isOneToOne: false
            referencedRelation: "stock_transfers"
            referencedColumns: ["id"]
          },
        ]
      }
      stock_transfers: {
        Row: {
          accepted_at: string | null
          accepted_by: string | null
          cancelled_at: string | null
          cancelled_by: string | null
          created_at: string
          created_by: string | null
          from_organization_id: string
          id: string
          notes: string | null
          reject_reason: string | null
          rejected_at: string | null
          rejected_by: string | null
          status: string
          to_organization_id: string
          total_qty: number
          total_value: number
          transfer_date: string
          transfer_number: string
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string | null
          accepted_by?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          created_at?: string
          created_by?: string | null
          from_organization_id: string
          id?: string
          notes?: string | null
          reject_reason?: string | null
          rejected_at?: string | null
          rejected_by?: string | null
          status?: string
          to_organization_id: string
          total_qty?: number
          total_value?: number
          transfer_date?: string
          transfer_number: string
        }
        Update: {
          accepted_at?: string | null
          accepted_by?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          created_at?: string
          created_by?: string | null
          from_organization_id?: string
          id?: string
          notes?: string | null
          reject_reason?: string | null
          rejected_at?: string | null
          rejected_by?: string | null
          status?: string
          to_organization_id?: string
          total_qty?: number
          total_value?: number
          transfer_date?: string
          transfer_number?: string
        }
        Relationships: [
          {
            foreignKeyName: "stock_transfers_from_organization_id_fkey"
            columns: ["from_organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_transfers_from_organization_id_fkey"
            columns: ["from_organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "stock_transfers_to_organization_id_fkey"
            columns: ["to_organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_transfers_to_organization_id_fkey"
            columns: ["to_organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      stock_wastage: {
        Row: {
          cost_value: number
          created_at: string
          created_by: string | null
          doc_number: string
          id: string
          notes: string | null
          organization_id: string
          quantity: number
          reason: string
          reversed_at: string | null
          reversed_by: string | null
          unit_cost: number
          variant_id: string
          wasted_on: string
        }
        ComputedFields: never
        Insert: {
          cost_value?: number
          created_at?: string
          created_by?: string | null
          doc_number: string
          id?: string
          notes?: string | null
          organization_id: string
          quantity: number
          reason: string
          reversed_at?: string | null
          reversed_by?: string | null
          unit_cost?: number
          variant_id: string
          wasted_on?: string
        }
        Update: {
          cost_value?: number
          created_at?: string
          created_by?: string | null
          doc_number?: string
          id?: string
          notes?: string | null
          organization_id?: string
          quantity?: number
          reason?: string
          reversed_at?: string | null
          reversed_by?: string | null
          unit_cost?: number
          variant_id?: string
          wasted_on?: string
        }
        Relationships: [
          {
            foreignKeyName: "stock_wastage_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_wastage_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "stock_wastage_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      storefront_signals_cache: {
        Row: {
          computed_at: string
          organization_id: string
          payload: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          computed_at?: string
          organization_id: string
          payload: NonNullable<Json>
        }
        Update: {
          computed_at?: string
          organization_id?: string
          payload?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "storefront_signals_cache_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "storefront_signals_cache_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      storefront_tryons: {
        Row: {
          created_at: string
          error: string | null
          id: string
          model: string | null
          ok: boolean
          organization_id: string
          product_id: string | null
          visitor_hash: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          error?: string | null
          id?: string
          model?: string | null
          ok?: boolean
          organization_id: string
          product_id?: string | null
          visitor_hash: string
        }
        Update: {
          created_at?: string
          error?: string | null
          id?: string
          model?: string | null
          ok?: boolean
          organization_id?: string
          product_id?: string | null
          visitor_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "storefront_tryons_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "storefront_tryons_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      student_balance_audit: {
        Row: {
          academic_year_id: string | null
          adjusted_by: string | null
          adjusted_by_name: string | null
          adjustment_type: string
          change_amount: number
          created_at: string | null
          id: string
          new_balance: number
          old_balance: number
          organization_id: string
          reason_code: string
          reason_code_label: string | null
          reason_detail: string | null
          student_id: string
          voucher_number: string
        }
        ComputedFields: never
        Insert: {
          academic_year_id?: string | null
          adjusted_by?: string | null
          adjusted_by_name?: string | null
          adjustment_type: string
          change_amount?: number
          created_at?: string | null
          id?: string
          new_balance?: number
          old_balance?: number
          organization_id: string
          reason_code: string
          reason_code_label?: string | null
          reason_detail?: string | null
          student_id: string
          voucher_number: string
        }
        Update: {
          academic_year_id?: string | null
          adjusted_by?: string | null
          adjusted_by_name?: string | null
          adjustment_type?: string
          change_amount?: number
          created_at?: string | null
          id?: string
          new_balance?: number
          old_balance?: number
          organization_id?: string
          reason_code?: string
          reason_code_label?: string | null
          reason_detail?: string | null
          student_id?: string
          voucher_number?: string
        }
        Relationships: [
          {
            foreignKeyName: "student_balance_audit_academic_year_id_fkey"
            columns: ["academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_years"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_balance_audit_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_balance_audit_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "student_balance_audit_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      student_fees: {
        Row: {
          academic_year_id: string
          amount: number
          created_at: string | null
          discount: number | null
          discount_reason: string | null
          due_date: string | null
          fee_head_id: string | null
          fee_structure_id: string | null
          id: string
          late_fee: number | null
          notes: string | null
          organization_id: string
          paid_amount: number | null
          paid_date: string | null
          payment_id: string | null
          payment_method: string | null
          payment_receipt_id: string | null
          period_month: number | null
          period_year: number | null
          sale_id: string | null
          status: string | null
          student_id: string
          transaction_id: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          academic_year_id: string
          amount: number
          created_at?: string | null
          discount?: number | null
          discount_reason?: string | null
          due_date?: string | null
          fee_head_id?: string | null
          fee_structure_id?: string | null
          id?: string
          late_fee?: number | null
          notes?: string | null
          organization_id: string
          paid_amount?: number | null
          paid_date?: string | null
          payment_id?: string | null
          payment_method?: string | null
          payment_receipt_id?: string | null
          period_month?: number | null
          period_year?: number | null
          sale_id?: string | null
          status?: string | null
          student_id: string
          transaction_id?: string | null
          updated_at?: string | null
        }
        Update: {
          academic_year_id?: string
          amount?: number
          created_at?: string | null
          discount?: number | null
          discount_reason?: string | null
          due_date?: string | null
          fee_head_id?: string | null
          fee_structure_id?: string | null
          id?: string
          late_fee?: number | null
          notes?: string | null
          organization_id?: string
          paid_amount?: number | null
          paid_date?: string | null
          payment_id?: string | null
          payment_method?: string | null
          payment_receipt_id?: string | null
          period_month?: number | null
          period_year?: number | null
          sale_id?: string | null
          status?: string | null
          student_id?: string
          transaction_id?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "student_fees_academic_year_id_fkey"
            columns: ["academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_years"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_fees_fee_head_id_fkey"
            columns: ["fee_head_id"]
            isOneToOne: false
            referencedRelation: "fee_heads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_fees_fee_structure_id_fkey"
            columns: ["fee_structure_id"]
            isOneToOne: false
            referencedRelation: "fee_structures"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_fees_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_fees_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "student_fees_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_fees_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales_with_customer"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_fees_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      student_ledger_entries: {
        Row: {
          created_at: string | null
          created_by: string | null
          credit: number
          debit: number
          id: string
          organization_id: string
          particulars: string | null
          student_id: string
          transaction_date: string | null
          voucher_no: string | null
          voucher_type: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          created_by?: string | null
          credit?: number
          debit?: number
          id?: string
          organization_id: string
          particulars?: string | null
          student_id: string
          transaction_date?: string | null
          voucher_no?: string | null
          voucher_type: string
        }
        Update: {
          created_at?: string | null
          created_by?: string | null
          credit?: number
          debit?: number
          id?: string
          organization_id?: string
          particulars?: string | null
          student_id?: string
          transaction_date?: string | null
          voucher_no?: string | null
          voucher_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "student_ledger_entries_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_ledger_entries_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "student_ledger_entries_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      students: {
        Row: {
          academic_year_id: string | null
          address: string | null
          admission_date: string | null
          admission_number: string
          class_id: string | null
          closing_fees_balance: number | null
          created_at: string | null
          customer_id: string | null
          date_of_birth: string | null
          deleted_at: string | null
          deleted_by: string | null
          division: string | null
          emergency_contact: string | null
          fees_opening_is_net: boolean
          gender: string | null
          id: string
          is_new_admission: boolean
          notes: string | null
          organization_id: string
          parent_email: string | null
          parent_name: string | null
          parent_phone: string | null
          parent_relation: string | null
          photo_url: string | null
          roll_number: string | null
          status: string | null
          student_name: string
          updated_at: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          academic_year_id?: string | null
          address?: string | null
          admission_date?: string | null
          admission_number: string
          class_id?: string | null
          closing_fees_balance?: number | null
          created_at?: string | null
          customer_id?: string | null
          date_of_birth?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          division?: string | null
          emergency_contact?: string | null
          fees_opening_is_net?: boolean
          gender?: string | null
          id?: string
          is_new_admission?: boolean
          notes?: string | null
          organization_id: string
          parent_email?: string | null
          parent_name?: string | null
          parent_phone?: string | null
          parent_relation?: string | null
          photo_url?: string | null
          roll_number?: string | null
          status?: string | null
          student_name: string
          updated_at?: string | null
          user_id?: string | null
        }
        Update: {
          academic_year_id?: string | null
          address?: string | null
          admission_date?: string | null
          admission_number?: string
          class_id?: string | null
          closing_fees_balance?: number | null
          created_at?: string | null
          customer_id?: string | null
          date_of_birth?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          division?: string | null
          emergency_contact?: string | null
          fees_opening_is_net?: boolean
          gender?: string | null
          id?: string
          is_new_admission?: boolean
          notes?: string | null
          organization_id?: string
          parent_email?: string | null
          parent_name?: string | null
          parent_phone?: string | null
          parent_relation?: string | null
          photo_url?: string | null
          roll_number?: string | null
          status?: string | null
          student_name?: string
          updated_at?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "students_academic_year_id_fkey"
            columns: ["academic_year_id"]
            isOneToOne: false
            referencedRelation: "academic_years"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "students_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "school_classes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "students_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "students_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "students_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      supplier_brand_discounts: {
        Row: {
          brand: string
          created_at: string | null
          discount_percent: number
          id: string
          organization_id: string
          supplier_id: string
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          brand: string
          created_at?: string | null
          discount_percent?: number
          id?: string
          organization_id: string
          supplier_id: string
          updated_at?: string | null
        }
        Update: {
          brand?: string
          created_at?: string | null
          discount_percent?: number
          id?: string
          organization_id?: string
          supplier_id?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "supplier_brand_discounts_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_brand_discounts_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "supplier_brand_discounts_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      suppliers: {
        Row: {
          address: string | null
          contact_person: string | null
          created_at: string | null
          deleted_at: string | null
          deleted_by: string | null
          email: string | null
          gst_number: string | null
          id: string
          opening_balance: number | null
          organization_id: string
          phone: string | null
          supplier_code: string | null
          supplier_name: string
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          contact_person?: string | null
          created_at?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          email?: string | null
          gst_number?: string | null
          id?: string
          opening_balance?: number | null
          organization_id: string
          phone?: string | null
          supplier_code?: string | null
          supplier_name: string
          updated_at?: string | null
        }
        Update: {
          address?: string | null
          contact_person?: string | null
          created_at?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          email?: string | null
          gst_number?: string | null
          id?: string
          opening_balance?: number | null
          organization_id?: string
          phone?: string | null
          supplier_code?: string | null
          supplier_name?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "suppliers_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "suppliers_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      support_settings: {
        Row: {
          id: number
          updated_at: string
          whatsapp_group_jid: string | null
          whatsapp_group_name: string | null
        }
        ComputedFields: never
        Insert: {
          id?: number
          updated_at?: string
          whatsapp_group_jid?: string | null
          whatsapp_group_name?: string | null
        }
        Update: {
          id?: number
          updated_at?: string
          whatsapp_group_jid?: string | null
          whatsapp_group_name?: string | null
        }
        Relationships: []
      }
      support_tokens: {
        Row: {
          admin_note: string | null
          category: string
          closed_at: string | null
          contact_phone: string
          created_at: string
          id: string
          message: string
          organization_id: string | null
          organization_name: string | null
          page_path: string | null
          status: string
          token_no: number
          updated_at: string
          user_email: string | null
          user_id: string | null
          user_name: string | null
          whatsapp_error: string | null
          whatsapp_status: string
        }
        ComputedFields: never
        Insert: {
          admin_note?: string | null
          category?: string
          closed_at?: string | null
          contact_phone: string
          created_at?: string
          id?: string
          message: string
          organization_id?: string | null
          organization_name?: string | null
          page_path?: string | null
          status?: string
          token_no?: number
          updated_at?: string
          user_email?: string | null
          user_id?: string | null
          user_name?: string | null
          whatsapp_error?: string | null
          whatsapp_status?: string
        }
        Update: {
          admin_note?: string | null
          category?: string
          closed_at?: string | null
          contact_phone?: string
          created_at?: string
          id?: string
          message?: string
          organization_id?: string | null
          organization_name?: string | null
          page_path?: string | null
          status?: string
          token_no?: number
          updated_at?: string
          user_email?: string | null
          user_id?: string | null
          user_name?: string | null
          whatsapp_error?: string | null
          whatsapp_status?: string
        }
        Relationships: [
          {
            foreignKeyName: "support_tokens_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_tokens_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      teachers: {
        Row: {
          can_view_fees: boolean | null
          can_view_students: boolean | null
          created_at: string | null
          date_of_joining: string | null
          deleted_at: string | null
          email: string | null
          employee_id: string | null
          id: string
          organization_id: string
          phone: string | null
          qualification: string | null
          status: string | null
          subjects: string[] | null
          teacher_code: string
          teacher_name: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          can_view_fees?: boolean | null
          can_view_students?: boolean | null
          created_at?: string | null
          date_of_joining?: string | null
          deleted_at?: string | null
          email?: string | null
          employee_id?: string | null
          id?: string
          organization_id: string
          phone?: string | null
          qualification?: string | null
          status?: string | null
          subjects?: string[] | null
          teacher_code: string
          teacher_name: string
          user_id?: string | null
        }
        Update: {
          can_view_fees?: boolean | null
          can_view_students?: boolean | null
          created_at?: string | null
          date_of_joining?: string | null
          deleted_at?: string | null
          email?: string | null
          employee_id?: string | null
          id?: string
          organization_id?: string
          phone?: string | null
          qualification?: string | null
          status?: string | null
          subjects?: string[] | null
          teacher_code?: string
          teacher_name?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "teachers_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "teachers_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "teachers_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      team_chat_messages: {
        Row: {
          body: string
          created_at: string
          id: string
          organization_id: string
          read_at: string | null
          recipient_user_id: string
          reply_to_id: string | null
          sender_name: string | null
          sender_user_id: string
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          id?: string
          organization_id: string
          read_at?: string | null
          recipient_user_id: string
          reply_to_id?: string | null
          sender_name?: string | null
          sender_user_id: string
        }
        Update: {
          body?: string
          created_at?: string
          id?: string
          organization_id?: string
          read_at?: string | null
          recipient_user_id?: string
          reply_to_id?: string | null
          sender_name?: string | null
          sender_user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "team_chat_messages_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "team_chat_messages_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "team_chat_messages_reply_to_id_fkey"
            columns: ["reply_to_id"]
            isOneToOne: false
            referencedRelation: "team_chat_messages"
            referencedColumns: ["id"]
          },
        ]
      }
      transporters: {
        Row: {
          address: string | null
          alternate_phone: string | null
          booking_station: string | null
          city: string | null
          contact_person: string | null
          created_at: string
          created_by: string | null
          deleted_at: string | null
          delivery_area: string | null
          email: string | null
          id: string
          is_active: boolean
          notes: string | null
          organization_id: string
          phone: string | null
          pincode: string | null
          state: string | null
          transport_mode: string
          transporter_gstin: string | null
          transporter_name: string
          updated_at: string
          vehicle_number: string | null
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          alternate_phone?: string | null
          booking_station?: string | null
          city?: string | null
          contact_person?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          delivery_area?: string | null
          email?: string | null
          id?: string
          is_active?: boolean
          notes?: string | null
          organization_id: string
          phone?: string | null
          pincode?: string | null
          state?: string | null
          transport_mode?: string
          transporter_gstin?: string | null
          transporter_name: string
          updated_at?: string
          vehicle_number?: string | null
        }
        Update: {
          address?: string | null
          alternate_phone?: string | null
          booking_station?: string | null
          city?: string | null
          contact_person?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          delivery_area?: string | null
          email?: string | null
          id?: string
          is_active?: boolean
          notes?: string | null
          organization_id?: string
          phone?: string | null
          pincode?: string | null
          state?: string | null
          transport_mode?: string
          transporter_gstin?: string | null
          transporter_name?: string
          updated_at?: string
          vehicle_number?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "transporters_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transporters_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      user_permissions: {
        Row: {
          created_at: string | null
          id: string
          organization_id: string
          permissions: NonNullable<Json>
          updated_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          id?: string
          organization_id: string
          permissions?: NonNullable<Json>
          updated_at?: string | null
          user_id: string
        }
        Update: {
          created_at?: string | null
          id?: string
          organization_id?: string
          permissions?: NonNullable<Json>
          updated_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_permissions_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_permissions_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      user_roles: {
        Row: {
          created_at: string | null
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string | null
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      user_screen_time: {
        Row: {
          active_seconds: number
          app_session_id: string
          created_at: string
          device: string | null
          ended_reason: string | null
          id: string
          last_seen_at: string
          organization_id: string
          screen: string
          started_at: string
          user_email: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          active_seconds?: number
          app_session_id: string
          created_at?: string
          device?: string | null
          ended_reason?: string | null
          id: string
          last_seen_at: string
          organization_id: string
          screen: string
          started_at: string
          user_email?: string | null
          user_id: string
        }
        Update: {
          active_seconds?: number
          app_session_id?: string
          created_at?: string
          device?: string | null
          ended_reason?: string | null
          id?: string
          last_seen_at?: string
          organization_id?: string
          screen?: string
          started_at?: string
          user_email?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_screen_time_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_screen_time_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      variant_barcodes: {
        Row: {
          barcode: string
          created_at: string
          created_by: string | null
          id: string
          organization_id: string
          variant_id: string
        }
        ComputedFields: never
        Insert: {
          barcode: string
          created_at?: string
          created_by?: string | null
          id?: string
          organization_id: string
          variant_id: string
        }
        Update: {
          barcode?: string
          created_at?: string
          created_by?: string | null
          id?: string
          organization_id?: string
          variant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "variant_barcodes_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "variant_barcodes_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "variant_barcodes_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      voucher_entries: {
        Row: {
          category: string | null
          client_request_id: string | null
          created_at: string | null
          created_by: string | null
          deleted_at: string | null
          deleted_by: string | null
          description: string | null
          discount_amount: number | null
          discount_reason: string | null
          id: string
          notes: string | null
          organization_id: string
          paid_by: string | null
          payment_method: string | null
          receipt_number: string | null
          receiving_bank_account_id: string | null
          reference_id: string | null
          reference_type: string | null
          total_amount: number
          updated_at: string | null
          voucher_date: string
          voucher_number: string
          voucher_type: string
        }
        ComputedFields: never
        Insert: {
          category?: string | null
          client_request_id?: string | null
          created_at?: string | null
          created_by?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          description?: string | null
          discount_amount?: number | null
          discount_reason?: string | null
          id?: string
          notes?: string | null
          organization_id: string
          paid_by?: string | null
          payment_method?: string | null
          receipt_number?: string | null
          receiving_bank_account_id?: string | null
          reference_id?: string | null
          reference_type?: string | null
          total_amount?: number
          updated_at?: string | null
          voucher_date?: string
          voucher_number: string
          voucher_type: string
        }
        Update: {
          category?: string | null
          client_request_id?: string | null
          created_at?: string | null
          created_by?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          description?: string | null
          discount_amount?: number | null
          discount_reason?: string | null
          id?: string
          notes?: string | null
          organization_id?: string
          paid_by?: string | null
          payment_method?: string | null
          receipt_number?: string | null
          receiving_bank_account_id?: string | null
          reference_id?: string | null
          reference_type?: string | null
          total_amount?: number
          updated_at?: string | null
          voucher_date?: string
          voucher_number?: string
          voucher_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "voucher_entries_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "voucher_entries_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "voucher_entries_receiving_bank_account_id_fkey"
            columns: ["receiving_bank_account_id"]
            isOneToOne: false
            referencedRelation: "organization_bank_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      voucher_items: {
        Row: {
          account_id: string
          created_at: string | null
          credit_amount: number | null
          debit_amount: number | null
          deleted_at: string | null
          deleted_by: string | null
          description: string | null
          id: string
          voucher_id: string
        }
        ComputedFields: never
        Insert: {
          account_id: string
          created_at?: string | null
          credit_amount?: number | null
          debit_amount?: number | null
          deleted_at?: string | null
          deleted_by?: string | null
          description?: string | null
          id?: string
          voucher_id: string
        }
        Update: {
          account_id?: string
          created_at?: string | null
          credit_amount?: number | null
          debit_amount?: number | null
          deleted_at?: string | null
          deleted_by?: string | null
          description?: string | null
          id?: string
          voucher_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "voucher_items_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "account_ledgers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "voucher_items_voucher_id_fkey"
            columns: ["voucher_id"]
            isOneToOne: false
            referencedRelation: "voucher_entries"
            referencedColumns: ["id"]
          },
        ]
      }
      website_enquiries: {
        Row: {
          billed_at: string | null
          created_at: string
          customer_name: string
          customer_phone: string
          hold_until: string | null
          id: string
          kind: string
          message: string | null
          online_paid_amount: number | null
          online_paid_at: string | null
          online_payment_id: string | null
          order_lines: Json | null
          organization_id: string
          product_id: string | null
          sale_id: string | null
          shopper_id: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          billed_at?: string | null
          created_at?: string
          customer_name: string
          customer_phone: string
          hold_until?: string | null
          id?: string
          kind?: string
          message?: string | null
          online_paid_amount?: number | null
          online_paid_at?: string | null
          online_payment_id?: string | null
          order_lines?: Json | null
          organization_id: string
          product_id?: string | null
          sale_id?: string | null
          shopper_id?: string | null
          status?: string
        }
        Update: {
          billed_at?: string | null
          created_at?: string
          customer_name?: string
          customer_phone?: string
          hold_until?: string | null
          id?: string
          kind?: string
          message?: string | null
          online_paid_amount?: number | null
          online_paid_at?: string | null
          online_payment_id?: string | null
          order_lines?: Json | null
          organization_id?: string
          product_id?: string | null
          sale_id?: string | null
          shopper_id?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "website_enquiries_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "website_enquiries_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "website_enquiries_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "website_enquiries_shopper_id_fkey"
            columns: ["shopper_id"]
            isOneToOne: false
            referencedRelation: "website_shoppers"
            referencedColumns: ["id"]
          },
        ]
      }
      website_enquiry_rate_limits: {
        Row: {
          client_ip: string
          hit_count: number
          organization_id: string
          window_started_at: string
        }
        ComputedFields: never
        Insert: {
          client_ip: string
          hit_count?: number
          organization_id: string
          window_started_at?: string
        }
        Update: {
          client_ip?: string
          hit_count?: number
          organization_id?: string
          window_started_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "website_enquiry_rate_limits_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "website_enquiry_rate_limits_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      website_menus: {
        Row: {
          category_filter: string | null
          created_at: string
          display_order: number
          id: string
          is_active: boolean
          label: string
          organization_id: string
          parent_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          category_filter?: string | null
          created_at?: string
          display_order?: number
          id?: string
          is_active?: boolean
          label: string
          organization_id: string
          parent_id?: string | null
          updated_at?: string
        }
        Update: {
          category_filter?: string | null
          created_at?: string
          display_order?: number
          id?: string
          is_active?: boolean
          label?: string
          organization_id?: string
          parent_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "website_menus_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "website_menus_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "website_menus_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "website_menus"
            referencedColumns: ["id"]
          },
        ]
      }
      website_products: {
        Row: {
          created_at: string
          description: string | null
          display_name: string | null
          display_order: number
          display_price: number | null
          id: string
          is_active: boolean
          organization_id: string
          photo_urls: string[]
          product_id: string
          spin_urls: string[]
          updated_at: string
          variant_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          display_name?: string | null
          display_order?: number
          display_price?: number | null
          id?: string
          is_active?: boolean
          organization_id: string
          photo_urls?: string[]
          product_id: string
          spin_urls?: string[]
          updated_at?: string
          variant_id?: string | null
        }
        Update: {
          created_at?: string
          description?: string | null
          display_name?: string | null
          display_order?: number
          display_price?: number | null
          id?: string
          is_active?: boolean
          organization_id?: string
          photo_urls?: string[]
          product_id?: string
          spin_urls?: string[]
          updated_at?: string
          variant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "website_products_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "website_products_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "website_products_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "website_products_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      website_settings: {
        Row: {
          created_at: string
          custom_domain: string | null
          facebook_url: string | null
          instagram_url: string | null
          is_published: boolean
          organization_id: string
          slug: string
          theme_accent_color: string | null
          updated_at: string
          whatsapp_number: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          custom_domain?: string | null
          facebook_url?: string | null
          instagram_url?: string | null
          is_published?: boolean
          organization_id: string
          slug: string
          theme_accent_color?: string | null
          updated_at?: string
          whatsapp_number?: string | null
        }
        Update: {
          created_at?: string
          custom_domain?: string | null
          facebook_url?: string | null
          instagram_url?: string | null
          is_published?: boolean
          organization_id?: string
          slug?: string
          theme_accent_color?: string | null
          updated_at?: string
          whatsapp_number?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "website_settings_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "website_settings_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      website_shoppers: {
        Row: {
          address: string | null
          created_at: string
          customer_id: string | null
          customer_name: string | null
          id: string
          key_hash: string
          last_seen_at: string
          organization_id: string
          phone: string | null
          pincode: string | null
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          created_at?: string
          customer_id?: string | null
          customer_name?: string | null
          id?: string
          key_hash: string
          last_seen_at?: string
          organization_id: string
          phone?: string | null
          pincode?: string | null
        }
        Update: {
          address?: string | null
          created_at?: string
          customer_id?: string | null
          customer_name?: string | null
          id?: string
          key_hash?: string
          last_seen_at?: string
          organization_id?: string
          phone?: string | null
          pincode?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "website_shoppers_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "website_shoppers_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "website_shoppers_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      whatsapp_api_settings: {
        Row: {
          access_token: string | null
          api_provider: string
          api_version: string
          auto_send_fee_receipt: boolean | null
          auto_send_fee_reminder: boolean | null
          auto_send_invoice: boolean
          auto_send_invoice_link: boolean | null
          auto_send_payment_receipt: boolean
          auto_send_payment_reminder: boolean
          auto_send_quotation: boolean
          auto_send_sale_order: boolean
          builtin_connected_number: string | null
          builtin_group_id: string | null
          builtin_group_invite_fallback: boolean
          builtin_group_name: string | null
          builtin_save_contacts: boolean
          builtin_status: string | null
          builtin_status_at: string | null
          business_hours_enabled: boolean | null
          business_hours_end: string | null
          business_hours_start: string | null
          business_id: string | null
          business_name: string | null
          button_followup_message: string | null
          chatbot_enabled: boolean | null
          chatbot_greeting: string | null
          chatbot_system_prompt: string | null
          created_at: string
          custom_api_url: string | null
          fee_receipt_template_name: string | null
          fee_receipt_template_params: Json | null
          fee_reminder_template_name: string | null
          fee_reminder_template_params: Json | null
          followup_chat_message: string | null
          followup_invoice_message: string | null
          followup_menu_message: string | null
          followup_review_message: string | null
          followup_social_message: string | null
          handoff_keywords: string[] | null
          id: string
          invoice_document_template_name: string | null
          invoice_document_template_params: Json | null
          invoice_link_message: string | null
          invoice_pdf_template: string | null
          invoice_template_name: string | null
          invoice_template_params: Json | null
          is_active: boolean
          organization_id: string
          outside_hours_message: string | null
          payment_reminder_template_name: string | null
          payment_reminder_template_params: Json | null
          pdf_min_amount: number | null
          phone_number_id: string | null
          provider: string
          quotation_template_name: string | null
          quotation_template_params: Json | null
          sale_order_template_name: string | null
          sale_order_template_params: Json | null
          selected_invoice_template_id: string | null
          selected_payment_reminder_template_id: string | null
          selected_quotation_template_id: string | null
          selected_sale_order_template_id: string | null
          send_followup_on_button_click: boolean | null
          send_invoice_pdf: boolean | null
          send_provider: string
          social_links: Json | null
          updated_at: string
          use_default_api: boolean | null
          use_document_header_template: boolean | null
          waba_id: string | null
          wappconnect_connected_number: string | null
          wappconnect_pdf_invoice_template: string | null
          wappconnect_single_message: boolean
          webhook_verify_token: string | null
          website_only: boolean
        }
        ComputedFields: never
        Insert: {
          access_token?: string | null
          api_provider?: string
          api_version?: string
          auto_send_fee_receipt?: boolean | null
          auto_send_fee_reminder?: boolean | null
          auto_send_invoice?: boolean
          auto_send_invoice_link?: boolean | null
          auto_send_payment_receipt?: boolean
          auto_send_payment_reminder?: boolean
          auto_send_quotation?: boolean
          auto_send_sale_order?: boolean
          builtin_connected_number?: string | null
          builtin_group_id?: string | null
          builtin_group_invite_fallback?: boolean
          builtin_group_name?: string | null
          builtin_save_contacts?: boolean
          builtin_status?: string | null
          builtin_status_at?: string | null
          business_hours_enabled?: boolean | null
          business_hours_end?: string | null
          business_hours_start?: string | null
          business_id?: string | null
          business_name?: string | null
          button_followup_message?: string | null
          chatbot_enabled?: boolean | null
          chatbot_greeting?: string | null
          chatbot_system_prompt?: string | null
          created_at?: string
          custom_api_url?: string | null
          fee_receipt_template_name?: string | null
          fee_receipt_template_params?: Json | null
          fee_reminder_template_name?: string | null
          fee_reminder_template_params?: Json | null
          followup_chat_message?: string | null
          followup_invoice_message?: string | null
          followup_menu_message?: string | null
          followup_review_message?: string | null
          followup_social_message?: string | null
          handoff_keywords?: string[] | null
          id?: string
          invoice_document_template_name?: string | null
          invoice_document_template_params?: Json | null
          invoice_link_message?: string | null
          invoice_pdf_template?: string | null
          invoice_template_name?: string | null
          invoice_template_params?: Json | null
          is_active?: boolean
          organization_id: string
          outside_hours_message?: string | null
          payment_reminder_template_name?: string | null
          payment_reminder_template_params?: Json | null
          pdf_min_amount?: number | null
          phone_number_id?: string | null
          provider?: string
          quotation_template_name?: string | null
          quotation_template_params?: Json | null
          sale_order_template_name?: string | null
          sale_order_template_params?: Json | null
          selected_invoice_template_id?: string | null
          selected_payment_reminder_template_id?: string | null
          selected_quotation_template_id?: string | null
          selected_sale_order_template_id?: string | null
          send_followup_on_button_click?: boolean | null
          send_invoice_pdf?: boolean | null
          send_provider?: string
          social_links?: Json | null
          updated_at?: string
          use_default_api?: boolean | null
          use_document_header_template?: boolean | null
          waba_id?: string | null
          wappconnect_connected_number?: string | null
          wappconnect_pdf_invoice_template?: string | null
          wappconnect_single_message?: boolean
          webhook_verify_token?: string | null
          website_only?: boolean
        }
        Update: {
          access_token?: string | null
          api_provider?: string
          api_version?: string
          auto_send_fee_receipt?: boolean | null
          auto_send_fee_reminder?: boolean | null
          auto_send_invoice?: boolean
          auto_send_invoice_link?: boolean | null
          auto_send_payment_receipt?: boolean
          auto_send_payment_reminder?: boolean
          auto_send_quotation?: boolean
          auto_send_sale_order?: boolean
          builtin_connected_number?: string | null
          builtin_group_id?: string | null
          builtin_group_invite_fallback?: boolean
          builtin_group_name?: string | null
          builtin_save_contacts?: boolean
          builtin_status?: string | null
          builtin_status_at?: string | null
          business_hours_enabled?: boolean | null
          business_hours_end?: string | null
          business_hours_start?: string | null
          business_id?: string | null
          business_name?: string | null
          button_followup_message?: string | null
          chatbot_enabled?: boolean | null
          chatbot_greeting?: string | null
          chatbot_system_prompt?: string | null
          created_at?: string
          custom_api_url?: string | null
          fee_receipt_template_name?: string | null
          fee_receipt_template_params?: Json | null
          fee_reminder_template_name?: string | null
          fee_reminder_template_params?: Json | null
          followup_chat_message?: string | null
          followup_invoice_message?: string | null
          followup_menu_message?: string | null
          followup_review_message?: string | null
          followup_social_message?: string | null
          handoff_keywords?: string[] | null
          id?: string
          invoice_document_template_name?: string | null
          invoice_document_template_params?: Json | null
          invoice_link_message?: string | null
          invoice_pdf_template?: string | null
          invoice_template_name?: string | null
          invoice_template_params?: Json | null
          is_active?: boolean
          organization_id?: string
          outside_hours_message?: string | null
          payment_reminder_template_name?: string | null
          payment_reminder_template_params?: Json | null
          pdf_min_amount?: number | null
          phone_number_id?: string | null
          provider?: string
          quotation_template_name?: string | null
          quotation_template_params?: Json | null
          sale_order_template_name?: string | null
          sale_order_template_params?: Json | null
          selected_invoice_template_id?: string | null
          selected_payment_reminder_template_id?: string | null
          selected_quotation_template_id?: string | null
          selected_sale_order_template_id?: string | null
          send_followup_on_button_click?: boolean | null
          send_invoice_pdf?: boolean | null
          send_provider?: string
          social_links?: Json | null
          updated_at?: string
          use_default_api?: boolean | null
          use_document_header_template?: boolean | null
          waba_id?: string | null
          wappconnect_connected_number?: string | null
          wappconnect_pdf_invoice_template?: string | null
          wappconnect_single_message?: boolean
          webhook_verify_token?: string | null
          website_only?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "whatsapp_api_settings_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "whatsapp_api_settings_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "whatsapp_api_settings_selected_invoice_template_id_fkey"
            columns: ["selected_invoice_template_id"]
            isOneToOne: false
            referencedRelation: "whatsapp_meta_templates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "whatsapp_api_settings_selected_payment_reminder_template_i_fkey"
            columns: ["selected_payment_reminder_template_id"]
            isOneToOne: false
            referencedRelation: "whatsapp_meta_templates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "whatsapp_api_settings_selected_quotation_template_id_fkey"
            columns: ["selected_quotation_template_id"]
            isOneToOne: false
            referencedRelation: "whatsapp_meta_templates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "whatsapp_api_settings_selected_sale_order_template_id_fkey"
            columns: ["selected_sale_order_template_id"]
            isOneToOne: false
            referencedRelation: "whatsapp_meta_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      whatsapp_conversations: {
        Row: {
          created_at: string
          customer_id: string | null
          customer_name: string | null
          customer_phone: string
          id: string
          last_message_at: string | null
          organization_id: string
          status: string | null
          unread_count: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          customer_id?: string | null
          customer_name?: string | null
          customer_phone: string
          id?: string
          last_message_at?: string | null
          organization_id: string
          status?: string | null
          unread_count?: number | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          customer_id?: string | null
          customer_name?: string | null
          customer_phone?: string
          id?: string
          last_message_at?: string | null
          organization_id?: string
          status?: string | null
          unread_count?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "whatsapp_conversations_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "whatsapp_conversations_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "whatsapp_conversations_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      whatsapp_credit_topups: {
        Row: {
          balance_after: number
          balance_before: number
          created_at: string
          created_by: string | null
          id: string
          lapsed: number
          messages: number
          note: string | null
          organization_id: string
          valid_until: string
        }
        ComputedFields: never
        Insert: {
          balance_after: number
          balance_before: number
          created_at?: string
          created_by?: string | null
          id?: string
          lapsed?: number
          messages: number
          note?: string | null
          organization_id: string
          valid_until: string
        }
        Update: {
          balance_after?: number
          balance_before?: number
          created_at?: string
          created_by?: string | null
          id?: string
          lapsed?: number
          messages?: number
          note?: string | null
          organization_id?: string
          valid_until?: string
        }
        Relationships: [
          {
            foreignKeyName: "whatsapp_credit_topups_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "whatsapp_credit_topups_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      whatsapp_group_joins: {
        Row: {
          contact_status: string | null
          created_at: string
          customer_name: string | null
          detail: string | null
          group_id: string
          group_status: string
          id: string
          organization_id: string
          phone: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          contact_status?: string | null
          created_at?: string
          customer_name?: string | null
          detail?: string | null
          group_id?: string
          group_status?: string
          id?: string
          organization_id: string
          phone: string
          updated_at?: string
        }
        Update: {
          contact_status?: string | null
          created_at?: string
          customer_name?: string | null
          detail?: string | null
          group_id?: string
          group_status?: string
          id?: string
          organization_id?: string
          phone?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "whatsapp_group_joins_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "whatsapp_group_joins_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      whatsapp_health_viewer_orgs: {
        Row: {
          created_at: string
          organization_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          organization_id: string
        }
        Update: {
          created_at?: string
          organization_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "whatsapp_health_viewer_orgs_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "whatsapp_health_viewer_orgs_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      whatsapp_logs: {
        Row: {
          created_at: string
          delivered_at: string | null
          error_message: string | null
          followup_data: Json | null
          id: string
          message: string | null
          organization_id: string
          pending_followup: boolean | null
          phone_number: string
          provider: string | null
          provider_response: Json | null
          read_at: string | null
          reference_id: string | null
          reference_type: string | null
          sent_at: string | null
          status: string
          template_name: string | null
          template_type: string
          wamid: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          delivered_at?: string | null
          error_message?: string | null
          followup_data?: Json | null
          id?: string
          message?: string | null
          organization_id: string
          pending_followup?: boolean | null
          phone_number: string
          provider?: string | null
          provider_response?: Json | null
          read_at?: string | null
          reference_id?: string | null
          reference_type?: string | null
          sent_at?: string | null
          status?: string
          template_name?: string | null
          template_type: string
          wamid?: string | null
        }
        Update: {
          created_at?: string
          delivered_at?: string | null
          error_message?: string | null
          followup_data?: Json | null
          id?: string
          message?: string | null
          organization_id?: string
          pending_followup?: boolean | null
          phone_number?: string
          provider?: string | null
          provider_response?: Json | null
          read_at?: string | null
          reference_id?: string | null
          reference_type?: string | null
          sent_at?: string | null
          status?: string
          template_name?: string | null
          template_type?: string
          wamid?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "whatsapp_logs_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "whatsapp_logs_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      whatsapp_logs_archive: {
        Row: {
          archived_at: string
          created_at: string
          delivered_at: string | null
          error_message: string | null
          followup_data: Json | null
          id: string
          message: string | null
          organization_id: string
          pending_followup: boolean | null
          phone_number: string
          provider_response: Json | null
          read_at: string | null
          reference_id: string | null
          reference_type: string | null
          sent_at: string | null
          status: string
          template_name: string | null
          template_type: string
          wamid: string | null
        }
        ComputedFields: never
        Insert: {
          archived_at?: string
          created_at: string
          delivered_at?: string | null
          error_message?: string | null
          followup_data?: Json | null
          id: string
          message?: string | null
          organization_id: string
          pending_followup?: boolean | null
          phone_number: string
          provider_response?: Json | null
          read_at?: string | null
          reference_id?: string | null
          reference_type?: string | null
          sent_at?: string | null
          status: string
          template_name?: string | null
          template_type: string
          wamid?: string | null
        }
        Update: {
          archived_at?: string
          created_at?: string
          delivered_at?: string | null
          error_message?: string | null
          followup_data?: Json | null
          id?: string
          message?: string | null
          organization_id?: string
          pending_followup?: boolean | null
          phone_number?: string
          provider_response?: Json | null
          read_at?: string | null
          reference_id?: string | null
          reference_type?: string | null
          sent_at?: string | null
          status?: string
          template_name?: string | null
          template_type?: string
          wamid?: string | null
        }
        Relationships: []
      }
      whatsapp_message_credits: {
        Row: {
          balance: number
          last_topup_at: string | null
          organization_id: string
          updated_at: string
          used_count: number
          valid_until: string | null
        }
        ComputedFields: never
        Insert: {
          balance?: number
          last_topup_at?: string | null
          organization_id: string
          updated_at?: string
          used_count?: number
          valid_until?: string | null
        }
        Update: {
          balance?: number
          last_topup_at?: string | null
          organization_id?: string
          updated_at?: string
          used_count?: number
          valid_until?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "whatsapp_message_credits_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "whatsapp_message_credits_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      whatsapp_message_stats: {
        Row: {
          created_at: string
          delivered_count: number
          failed_count: number
          id: string
          organization_id: string
          pending_count: number
          read_count: number
          sent_count: number
          stat_date: string
          total_count: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          delivered_count?: number
          failed_count?: number
          id?: string
          organization_id: string
          pending_count?: number
          read_count?: number
          sent_count?: number
          stat_date: string
          total_count?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          delivered_count?: number
          failed_count?: number
          id?: string
          organization_id?: string
          pending_count?: number
          read_count?: number
          sent_count?: number
          stat_date?: string
          total_count?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "whatsapp_message_stats_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "whatsapp_message_stats_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      whatsapp_message_stats_backup_20261022: {
        Row: {
          created_at: string | null
          delivered_count: number | null
          failed_count: number | null
          id: string | null
          organization_id: string | null
          pending_count: number | null
          read_count: number | null
          sent_count: number | null
          stat_date: string | null
          total_count: number | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          delivered_count?: number | null
          failed_count?: number | null
          id?: string | null
          organization_id?: string | null
          pending_count?: number | null
          read_count?: number | null
          sent_count?: number | null
          stat_date?: string | null
          total_count?: number | null
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          delivered_count?: number | null
          failed_count?: number | null
          id?: string | null
          organization_id?: string | null
          pending_count?: number | null
          read_count?: number | null
          sent_count?: number | null
          stat_date?: string | null
          total_count?: number | null
          updated_at?: string | null
        }
        Relationships: []
      }
      whatsapp_messages: {
        Row: {
          conversation_id: string
          created_at: string
          delivered_at: string | null
          direction: string
          error_message: string | null
          id: string
          media_url: string | null
          message_text: string | null
          message_type: string | null
          organization_id: string
          read_at: string | null
          sent_at: string | null
          status: string | null
          wamid: string | null
        }
        ComputedFields: never
        Insert: {
          conversation_id: string
          created_at?: string
          delivered_at?: string | null
          direction: string
          error_message?: string | null
          id?: string
          media_url?: string | null
          message_text?: string | null
          message_type?: string | null
          organization_id: string
          read_at?: string | null
          sent_at?: string | null
          status?: string | null
          wamid?: string | null
        }
        Update: {
          conversation_id?: string
          created_at?: string
          delivered_at?: string | null
          direction?: string
          error_message?: string | null
          id?: string
          media_url?: string | null
          message_text?: string | null
          message_type?: string | null
          organization_id?: string
          read_at?: string | null
          sent_at?: string | null
          status?: string | null
          wamid?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "whatsapp_messages_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "whatsapp_conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "whatsapp_messages_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "whatsapp_messages_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      whatsapp_meta_templates: {
        Row: {
          components: Json | null
          created_at: string | null
          id: string
          organization_id: string
          template_category: string | null
          template_language: string | null
          template_name: string
          template_status: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          components?: Json | null
          created_at?: string | null
          id?: string
          organization_id: string
          template_category?: string | null
          template_language?: string | null
          template_name: string
          template_status?: string | null
          updated_at?: string | null
        }
        Update: {
          components?: Json | null
          created_at?: string | null
          id?: string
          organization_id?: string
          template_category?: string | null
          template_language?: string | null
          template_name?: string
          template_status?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "whatsapp_meta_templates_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "whatsapp_meta_templates_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      whatsapp_official_accounts: {
        Row: {
          business_id: string | null
          checked_at: string | null
          connected_at: string
          connected_by: string | null
          display_phone_number: string | null
          first_delivered_at: string | null
          messaging_limit: string | null
          on_business_app: boolean
          organization_id: string
          phone_number_id: string
          quality_rating: string | null
          status: string
          status_note: string | null
          template_media: NonNullable<Json>
          token_expires_at: string | null
          updated_at: string
          verified_name: string | null
          waba_id: string
        }
        ComputedFields: never
        Insert: {
          business_id?: string | null
          checked_at?: string | null
          connected_at?: string
          connected_by?: string | null
          display_phone_number?: string | null
          first_delivered_at?: string | null
          messaging_limit?: string | null
          on_business_app?: boolean
          organization_id: string
          phone_number_id: string
          quality_rating?: string | null
          status?: string
          status_note?: string | null
          template_media?: NonNullable<Json>
          token_expires_at?: string | null
          updated_at?: string
          verified_name?: string | null
          waba_id: string
        }
        Update: {
          business_id?: string | null
          checked_at?: string | null
          connected_at?: string
          connected_by?: string | null
          display_phone_number?: string | null
          first_delivered_at?: string | null
          messaging_limit?: string | null
          on_business_app?: boolean
          organization_id?: string
          phone_number_id?: string
          quality_rating?: string | null
          status?: string
          status_note?: string | null
          template_media?: NonNullable<Json>
          token_expires_at?: string | null
          updated_at?: string
          verified_name?: string | null
          waba_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "whatsapp_official_accounts_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "whatsapp_official_accounts_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      whatsapp_official_campaigns: {
        Row: {
          campaign_id: string
          counts_dirty: boolean
          created_at: string
          lease_until: string | null
          next_run_at: string | null
          organization_id: string
          params: NonNullable<Json>
          template: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          campaign_id: string
          counts_dirty?: boolean
          created_at?: string
          lease_until?: string | null
          next_run_at?: string | null
          organization_id: string
          params?: NonNullable<Json>
          template: NonNullable<Json>
        }
        Update: {
          campaign_id?: string
          counts_dirty?: boolean
          created_at?: string
          lease_until?: string | null
          next_run_at?: string | null
          organization_id?: string
          params?: NonNullable<Json>
          template?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "whatsapp_official_campaigns_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: true
            referencedRelation: "bulk_whatsapp_campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "whatsapp_official_campaigns_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "whatsapp_official_campaigns_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      whatsapp_official_secrets: {
        Row: {
          access_token: string | null
          organization_id: string
          pending_at: string | null
          pending_business_id: string | null
          pending_expires_at: string | null
          pending_token: string | null
          pending_waba_id: string | null
          pin: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          access_token?: string | null
          organization_id: string
          pending_at?: string | null
          pending_business_id?: string | null
          pending_expires_at?: string | null
          pending_token?: string | null
          pending_waba_id?: string | null
          pin?: string | null
          updated_at?: string
        }
        Update: {
          access_token?: string | null
          organization_id?: string
          pending_at?: string | null
          pending_business_id?: string | null
          pending_expires_at?: string | null
          pending_token?: string | null
          pending_waba_id?: string | null
          pin?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "whatsapp_official_secrets_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "whatsapp_official_secrets_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      whatsapp_templates: {
        Row: {
          created_at: string | null
          id: string
          is_active: boolean | null
          message_template: string
          organization_id: string
          template_name: string
          template_type: string
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          id?: string
          is_active?: boolean | null
          message_template: string
          organization_id: string
          template_name: string
          template_type: string
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          id?: string
          is_active?: boolean | null
          message_template?: string
          organization_id?: string
          template_name?: string
          template_type?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "whatsapp_templates_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "whatsapp_templates_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      whatsapp_wappconnect_secrets: {
        Row: {
          created_at: string
          instance_id: string
          organization_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          instance_id: string
          organization_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          instance_id?: string
          organization_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "whatsapp_wappconnect_secrets_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "whatsapp_wappconnect_secrets_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
    }
    Views: {
      sales_with_customer: {
        Row: {
          ack_date: string | null
          ack_no: string | null
          card_amount: number | null
          cash_amount: number | null
          created_at: string | null
          created_by: string | null
          credit_applied: number | null
          credit_note_amount: number | null
          credit_note_id: string | null
          customer_address: string | null
          customer_email: string | null
          customer_gst_number: string | null
          customer_id: string | null
          customer_loyalty_points: number | null
          customer_name: string | null
          customer_phone: string | null
          deleted_at: string | null
          deleted_by: string | null
          delivery_status: string | null
          discount_amount: number | null
          due_date: string | null
          einvoice_error: string | null
          einvoice_qr_code: string | null
          einvoice_status: string | null
          flat_discount_amount: number | null
          flat_discount_percent: number | null
          gross_amount: number | null
          id: string | null
          invoice_type: string | null
          irn: string | null
          net_amount: number | null
          notes: string | null
          organization_id: string | null
          other_charges: number | null
          paid_amount: number | null
          payment_date: string | null
          payment_method: string | null
          payment_status: string | null
          payment_term: string | null
          points_redeemed_amount: number | null
          refund_amount: number | null
          resolved_address: string | null
          resolved_customer_name: string | null
          resolved_email: string | null
          resolved_phone: string | null
          round_off: number | null
          sale_date: string | null
          sale_number: string | null
          sale_return_adjust: number | null
          sale_type: string | null
          salesman: string | null
          shipping_address: string | null
          shipping_instructions: string | null
          signed_invoice: string | null
          signed_qr_code: string | null
          terms_conditions: string | null
          total_qty: number | null
          updated_at: string | null
          upi_amount: number | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "sales_credit_note_id_fkey"
            columns: ["credit_note_id"]
            isOneToOne: false
            referencedRelation: "credit_notes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      supplier_bill_payment_voucher_drift: {
        Row: {
          bill_id: string | null
          bill_paid_amount: number | null
          drift_amount: number | null
          net_amount: number | null
          organization_id: string | null
          software_bill_no: string | null
          supplier_id: string | null
          supplier_invoice_no: string | null
          voucher_payments_sum: number | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "purchase_bills_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_bills_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
          {
            foreignKeyName: "purchase_bills_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      v_accounting_invariants: {
        Row: {
          check_name: string | null
          detail: number | null
          entity_id: string | null
          entity_ref: string | null
          organization_id: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      v_dashboard_counts: {
        Row: {
          customer_count: number | null
          organization_id: string | null
          product_count: number | null
          supplier_count: number | null
        }
        ComputedFields: never
        Insert: {
          customer_count?: never
          organization_id?: string | null
          product_count?: never
          supplier_count?: never
        }
        Update: {
          customer_count?: never
          organization_id?: string | null
          product_count?: never
          supplier_count?: never
        }
        Relationships: []
      }
      v_dashboard_gross_profit: {
        Row: {
          gross_margin_percent: number | null
          gross_profit: number | null
          organization_id: string | null
          sale_day: string | null
          total_cost_amount: number | null
          total_sale_amount: number | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "sales_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      v_dashboard_purchase_returns: {
        Row: {
          organization_id: string | null
          return_count: number | null
          return_day: string | null
          total_returns: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      v_dashboard_purchase_summary: {
        Row: {
          bill_count: number | null
          organization_id: string | null
          purchase_day: string | null
          total_items_purchased: number | null
          total_paid_amount: number | null
          total_pending_amount: number | null
          total_purchase_amount: number | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "purchase_bills_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_bills_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      v_dashboard_receivables: {
        Row: {
          organization_id: string | null
          pending_count: number | null
          total_receivables: number | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "sales_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      v_dashboard_sale_returns: {
        Row: {
          organization_id: string | null
          return_count: number | null
          return_day: string | null
          total_returns: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      v_dashboard_sales_summary: {
        Row: {
          invoice_count: number | null
          organization_id: string | null
          sale_day: string | null
          sold_qty: number | null
          total_cash: number | null
          total_paid: number | null
          total_sales: number | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "sales_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      v_dashboard_stock_summary: {
        Row: {
          organization_id: string | null
          total_sale_value: number | null
          total_stock_qty: number | null
          total_stock_value: number | null
          total_variant_count: number | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "product_variants_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_variants_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "v_dashboard_counts"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      v_student_ledger: {
        Row: {
          academic_year_id: string | null
          credit: number | null
          debit: number | null
          description: string | null
          organization_id: string | null
          source_id: string | null
          source_table: string | null
          student_id: string | null
          transaction_date: string | null
          transaction_type: string | null
        }
        ComputedFields: never
        Relationships: []
      }
    }
    Functions: {
      _apply_bulk_purchase_insert_effects: {
        Args: { p_bill_id: string }
        Returns: undefined
      }
      _apply_purchase_chunk_effects: {
        Args: { p_bill_id: string; p_sku_ids: string[] }
        Returns: undefined
      }
      _assert_org_access: { Args: { p_org: string }; Returns: undefined }
      _assert_row_org_access: {
        Args: { p_id: string; p_table: unknown }
        Returns: undefined
      }
      _caller_org_scope: {
        Args: Record<PropertyKey, never>
        Returns: {
          all_orgs: boolean
          org_ids: string[]
        }[]
      }
      _customer_advance_applied_from_vouchers: {
        Args: {
          p_customer_id: string
          p_exclude_voucher_id?: string
          p_organization_id: string
        }
        Returns: number
      }
      _customer_advance_available: {
        Args: { p_customer_id: string; p_organization_id: string }
        Returns: number
      }
      _customer_advance_pool_cap: {
        Args: { p_customer_id: string; p_organization_id: string }
        Returns: number
      }
      _customer_cn_available_total: {
        Args: { p_customer_id: string; p_organization_id: string }
        Returns: {
          cn_available_total: number
          cn_pending_count: number
        }[]
      }
      _customer_cn_pool_row_available: {
        Args: {
          p_cn_credit_amount: number
          p_cn_used_amount: number
          p_credit_available_balance: number
          p_credit_note_id: string
          p_net_amount: number
        }
        Returns: number
      }
      _customer_sale_return_credit_total: {
        Args: { p_customer_id: string; p_organization_id: string }
        Returns: number
      }
      _draft_references_product: {
        Args: { p_draft_data: Json; p_product_id: string }
        Returns: boolean
      }
      _get_customer_party_balances_rows:
        | {
            Args: { p_organization_id: string }
            Returns: {
              out_advance_available: number
              out_customer_id: string
              out_customer_name: string
              out_direction: string
              out_net_position: number
              out_net_receivable: number
              out_signed_balance: number
              out_total_cr: number
              out_total_dr: number
            }[]
          }
        | {
            Args: { p_organization_id: string; p_search?: string }
            Returns: {
              out_advance_available: number
              out_customer_id: string
              out_customer_name: string
              out_direction: string
              out_net_position: number
              out_net_receivable: number
              out_signed_balance: number
              out_total_cr: number
              out_total_dr: number
            }[]
          }
      _get_customer_party_balances_rows_v2: {
        Args: { p_organization_id: string }
        Returns: {
          out_advance_available: number
          out_customer_id: string
          out_customer_name: string
          out_direction: string
          out_net_position: number
          out_net_receivable: number
          out_signed_balance: number
          out_total_cr: number
          out_total_dr: number
        }[]
      }
      _get_stock_reconciliation_rows: {
        Args: { p_organization_id: string }
        Returns: {
          out_barcode: string
          out_color: string
          out_drift: number
          out_opening_qty: number
          out_pending_dc: number
          out_product_name: string
          out_purchase_returns: number
          out_purchases: number
          out_recomputed_stock_qty: number
          out_sale_returns: number
          out_sales: number
          out_size: string
          out_stored_stock_qty: number
          out_variant_id: string
        }[]
      }
      _get_supplier_party_balances_rows: {
        Args: { p_organization_id: string }
        Returns: {
          out_direction: string
          out_net_payable: number
          out_signed_balance: number
          out_supplier_id: string
          out_supplier_name: string
          out_total_cr: number
          out_total_dr: number
        }[]
      }
      _godown_can_manage: {
        Args: { p_organization_id: string }
        Returns: boolean
      }
      _godown_doc_head: {
        Args: { p_doc_id: string; p_ref_type: string }
        Returns: {
          active: boolean
          doc_date: string
          doc_no: string
          organization_id: string
        }[]
      }
      _godown_doc_lines: {
        Args: { p_doc_id: string; p_ref_type: string }
        Returns: {
          qty: number
          rate: number
          variant_id: string
        }[]
      }
      _godown_sync_doc: {
        Args: {
          p_doc_id: string
          p_godown_id: string
          p_note: string
          p_organization_id: string
          p_ref_type: string
        }
        Returns: Json
      }
      _godown_sync_purchase: {
        Args: {
          p_bill_id: string
          p_godown_id: string
          p_note: string
          p_organization_id: string
        }
        Returns: Json
      }
      _group_stock_busy: { Args: Record<PropertyKey, never>; Returns: boolean }
      _group_stock_spread: {
        Args: { p_group_id: string; p_overwrite: boolean; p_variant_id: string }
        Returns: Json
      }
      _held_cart_references_product: {
        Args: { p_held_cart_data: Json; p_product_id: string }
        Returns: boolean
      }
      _increment_supplier_invoice_no: {
        Args: { prev: string }
        Returns: string
      }
      _is_cn_refund_payment_voucher: {
        Args: {
          p_description: string
          p_payment_method: string
          p_reference_type: string
          p_voucher_number: string
          p_voucher_type: string
        }
        Returns: boolean
      }
      _is_pos_exchange_refund_on_bill: {
        Args: { p_description: string; p_organization_id: string }
        Returns: boolean
      }
      _is_sale_day_receipt: {
        Args: { p_sale_date: string; p_voucher_date: string }
        Returns: boolean
      }
      _is_settlement_memo_receipt: {
        Args: { p_description: string; p_payment_method: string }
        Returns: boolean
      }
      _leads_app_can_see: {
        Args: { p_lead: string; p_org: string }
        Returns: boolean
      }
      _mfg_is_roll_size: { Args: { p_size: string }; Returns: boolean }
      _mfg_move_variant_stock: {
        Args: {
          p_lot_id: string
          p_lot_no: string
          p_note: string
          p_organization_id: string
          p_qty: number
          p_variant_id: string
        }
        Returns: undefined
      }
      _mfg_stage_output: {
        Args: { p_lot_id: string; p_pos: number }
        Returns: number
      }
      _mfg_variant_meters_used: {
        Args: { p_variant_id: string }
        Returns: number
      }
      _mfg_ws_balance: {
        Args: { p_variant_id: string; p_workshop_id: string }
        Returns: number
      }
      _mfg_ws_fabric_move: {
        Args: {
          p_meters: number
          p_note: string
          p_org: string
          p_ref: string
          p_variant_id: string
        }
        Returns: number
      }
      _mfg_ws_owner: { Args: { p_org: string }; Returns: boolean }
      _mfg_ws_rate: {
        Args: { p_variant_id: string; p_workshop_id: string }
        Returns: number
      }
      _next_supplier_invoice_in_series: {
        Args: { p_organization_id: string }
        Returns: string
      }
      _org_group_stock_sync: { Args: { p_group_id: string }; Returns: Json }
      _org_sale_receipt_settlement_by_sale: {
        Args: { p_organization_id: string }
        Returns: {
          sale_id: string
          settled_amt: number
        }[]
      }
      _org_sale_return_balance_remaining: {
        Args: { p_organization_id: string }
        Returns: {
          out_customer_id: string
          remaining: number
          sale_return_id: string
        }[]
      }
      _product_has_active_references: {
        Args: { p_organization_id: string; p_product_id: string }
        Returns: boolean
      }
      _product_has_live_document_lines: {
        Args: { p_product_id: string }
        Returns: boolean
      }
      _product_is_new_without_other_history: {
        Args: {
          p_bill_id: string
          p_organization_id: string
          p_product_id: string
        }
        Returns: boolean
      }
      _product_is_orphan: {
        Args: { p_organization_id: string; p_product_id: string }
        Returns: boolean
      }
      _raise_if_other_shop: {
        Args: { p_actual: string; p_expected: string; p_what: string }
        Returns: undefined
      }
      _sale_counter_tender_settled: {
        Args: {
          p_net: number
          p_sale_date: string
          p_sale_id: string
          p_tender: number
        }
        Returns: number
      }
      _sale_paid_cap: {
        Args: {
          p_net: number
          p_org_id: string
          p_sale_date: string
          p_sale_id: string
          p_sra: number
          p_tender: number
        }
        Returns: number
      }
      _sale_return_remaining_credit_for_balance: {
        Args: {
          p_credit_available_balance: number
          p_linked_sale_return_adjust: number
          p_net_amount: number
        }
        Returns: number
      }
      _salesman_tracking_hours: {
        Args: { p_organization_id: string }
        Returns: {
          end_min: number
          start_min: number
        }[]
      }
      _school_fee_get_debit_account: {
        Args: { p_mapped_method: string; p_org: string }
        Returns: string
      }
      _school_fee_get_or_create_cash_ledger: {
        Args: { p_org: string }
        Returns: string
      }
      _school_fee_get_or_create_default_income: {
        Args: { p_org: string }
        Returns: string
      }
      _school_fee_map_payment_method: {
        Args: { p_raw: string }
        Returns: string
      }
      _spin_bill_block_reason: {
        Args: {
          c: Omit<
            Database["public"]["Tables"]["spin_campaigns"]["Row"],
            Database["public"]["Tables"]["spin_campaigns"]["ComputedFields"]
          >
          s_date: string
          s_net: number
          s_type: string
        }
        Returns: string
      }
      _stock_movement_is_reversed_purchase_line: {
        Args: { p_reference_id: string; p_variant_id: string }
        Returns: boolean
      }
      _stock_transfer_can_receive: {
        Args: { p_org_id: string; p_uid: string }
        Returns: boolean
      }
      _stock_transfer_net_for_variant: {
        Args: { p_variant_id: string }
        Returns: number
      }
      _stock_transfer_return_to_sender: {
        Args: { p_note: string; p_transfer_id: string }
        Returns: undefined
      }
      _supplier_invoice_serial_parts: {
        Args: { inv: string }
        Returns: Record<string, unknown>
      }
      _voucher_financial_year_label: {
        Args: { p_date: string }
        Returns: string
      }
      _zero_unscanned_candidates: {
        Args: {
          p_exclude_variant_ids?: string[]
          p_organization_id: string
          p_session_id: string
        }
        Returns: {
          prior_qty: number
          pur_price: number
          variant_id: string
        }[]
      }
      accept_stock_transfer: { Args: { p_transfer_id: string }; Returns: Json }
      add_product_attribute_value: {
        Args: { p_kind: string; p_org: string; p_value: string }
        Returns: undefined
      }
      adjust_invoice_balance: {
        Args: {
          p_adjusted_by?: string
          p_adjustment_type: string
          p_amount_applied: number
          p_invoice_id: string
          p_notes?: string
          p_organization_id: string
          p_source_document_id: string
        }
        Returns: Json
      }
      adjust_student_fee_balance: {
        Args: {
          p_academic_year_id: string
          p_adjusted_by: string
          p_current_due: number
          p_new_balance: number
          p_organization_id: string
          p_reason_code_label: string
          p_reason_detail: string
          p_student_id: string
        }
        Returns: boolean
      }
      adjust_variant_stock: {
        Args: {
          p_bill_number?: string
          p_delta?: number
          p_notes?: string
          p_organization_id: string
          p_set_to?: number
          p_variant_id: string
        }
        Returns: Json
      }
      aggregate_and_cleanup_whatsapp_logs: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      allocate_supplier_invoice_number: {
        Args: { p_organization_id: string; p_supplier_id: string }
        Returns: string
      }
      append_purchase_bill_items_atomic: {
        Args: {
          p_bill_id: string
          p_first_line_number: number
          p_items: Json
          p_organization_id: string
        }
        Returns: Json
      }
      apply_credit_note_to_sale: {
        Args: {
          p_apply_amount: number
          p_customer_id: string
          p_organization_id: string
          p_sale_id: string
        }
        Returns: Json
      }
      apply_customer_advance_to_sale: {
        Args: {
          p_advance_id: string
          p_apply_amount: number
          p_organization_id: string
          p_sale_id: string
        }
        Returns: Json
      }
      apply_customer_points: {
        Args: {
          p_customer_id: string
          p_description?: string
          p_invoice_amount?: number
          p_kind: string
          p_organization_id: string
          p_points: number
          p_sale_id?: string
        }
        Returns: Json
      }
      apply_pos_credit: {
        Args: {
          p_adjusted_by?: string
          p_amount_applied: number
          p_idempotency_key: string
          p_notes?: string
          p_organization_id: string
          p_sale_id: string
          p_source_document_id: string
        }
        Returns: Json
      }
      apply_pos_credit_fifo: {
        Args: {
          p_adjusted_by?: string
          p_amount: number
          p_customer_id: string
          p_idempotency_key: string
          p_notes?: string
          p_organization_id: string
          p_sale_id: string
        }
        Returns: Json
      }
      apply_school_fee_receipt: {
        Args: {
          p_academic_year_id: string
          p_admission_number: string
          p_grand_total: number
          p_lines: Json
          p_organization_id: string
          p_paid_at: string
          p_payment_method: string
          p_receipt_number: string
          p_student_id: string
          p_student_name: string
          p_transaction_id: string
          p_voucher_date: string
        }
        Returns: Json
      }
      archive_audit_logs_older_than: {
        Args: { _days?: number }
        Returns: number
      }
      archive_whatsapp_logs_older_than: {
        Args: { _days?: number }
        Returns: number
      }
      assert_org_member: { Args: { p_org: string }; Returns: undefined }
      assert_platform_admin: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      assert_variant_stock_decrease_allowed: {
        Args: { p_decrease: number; p_variant_id: string }
        Returns: undefined
      }
      barcode_letter_clean: { Args: { p_prefix: string }; Returns: string }
      barcode_letter_count: {
        Args: { p_org: string; p_prefix: string }
        Returns: number
      }
      barcode_letter_highest: {
        Args: { p_org: string; p_prefix: string }
        Returns: number
      }
      barcode_letter_next: { Args: { p_org: string }; Returns: string }
      barcode_letter_taken: {
        Args: { p_code: string; p_org: string }
        Returns: boolean
      }
      bulk_update_purchase_items: {
        Args: { p_bill_id: string; p_items: Json }
        Returns: number
      }
      business_insights_area: {
        Args: { p_address: string; p_pin: string; p_place: string }
        Returns: string
      }
      business_insights_bills: {
        Args: {
          p_end: string
          p_hide_dc: boolean
          p_only_dc: boolean
          p_org_id: string
          p_start: string
        }
        Returns: {
          card: number
          cash: number
          customer_id: string
          day: string
          due: number
          finance: number
          id: string
          is_pos: boolean
          net: number
          upi: number
        }[]
      }
      business_insights_customer_groups: {
        Args: { p_hide_dc: boolean; p_only_dc: boolean; p_org_id: string }
        Returns: {
          bills_12m: number
          customer_id: string
          first_day: string
          grp: string
          last_day: string
          sales_12m: number
          sales_all: number
        }[]
      }
      can_add_phone_purchase: {
        Args: { p_organization_id: string }
        Returns: boolean
      }
      can_manage_user_rights: {
        Args: { p_organization_id: string; p_target_user_id: string }
        Returns: boolean
      }
      can_view_all_whatsapp_health: {
        Args: { _org_id: string; _user_id: string }
        Returns: boolean
      }
      cancel_invoice: {
        Args: { p_reason?: string; p_sale_id: string }
        Returns: Json
      }
      cancel_purchase_bill: {
        Args: { p_bill_id: string; p_reason?: string }
        Returns: Json
      }
      cancel_stock_transfer: { Args: { p_transfer_id: string }; Returns: Json }
      canonicalize_product_brand: { Args: { p_brand: string }; Returns: string }
      check_barcode_duplicate: {
        Args: {
          p_barcode: string
          p_exclude_variant_id?: string
          p_org_id: string
        }
        Returns: {
          barcode: string
          color: string
          product_name: string
          size: string
          stock_qty: number
          variant_id: string
        }[]
      }
      check_public_storefront_offer_code: {
        Args: { p_code: string; p_slug: string }
        Returns: Json
      }
      check_purchase_stock_dependencies: {
        Args: { p_bill_id: string }
        Returns: {
          current_stock: number
          product_name: string
          purchased_qty: number
          quantity: number
          sale_date: string
          sale_id: string
          sale_number: string
          size: string
          would_go_negative: boolean
        }[]
      }
      check_spin_code: {
        Args: { p_code: string; p_org: string }
        Returns: Json
      }
      claim_salesman_device: {
        Args: {
          p_device_id: string
          p_device_label?: string
          p_organization_id: string
          p_previous_device_id?: string
        }
        Returns: Json
      }
      cleanup_old_login_attempts: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      compute_daily_salesman_incentive: {
        Args: { p_incentive_date: string; p_org_id: string }
        Returns: {
          employee_id: string
          employee_name: string
          incentive_amount: number
          incentive_date: string
          is_eligible: boolean
          total_net_amount: number
          total_qty: number
        }[]
      }
      compute_sale_settlement: {
        Args: { p_org_id: string; p_sale_id: string }
        Returns: {
          new_paid: number
          new_status: string
        }[]
      }
      compute_sale_settlement_v2: {
        Args: { p_org_id: string; p_sale_id: string }
        Returns: {
          new_paid: number
          new_status: string
        }[]
      }
      consolidate_duplicate_brands: {
        Args: { p_org_id: string }
        Returns: Json
      }
      consolidate_duplicate_products: {
        Args: { p_dry_run?: boolean; p_org_id: string }
        Returns: Json
      }
      consume_backup_dispatch_ticket: {
        Args: { p_id: string; p_token: string }
        Returns: boolean
      }
      create_customer_link: { Args: { p_sale_id: string }; Returns: Json }
      create_exchange_excess_sale_return: {
        Args: { p_credit_note_id: string; p_organization_id: string }
        Returns: string
      }
      create_organization: {
        Args: { p_name: string; p_user_id?: string }
        Returns: Json
      }
      create_stock_transfer: {
        Args: {
          p_from_organization_id: string
          p_items: Json
          p_notes?: string
          p_to_organization_id: string
        }
        Returns: Json
      }
      customer_page_get: {
        Args: { p_subdomain: string; p_token: string }
        Returns: Json
      }
      customer_page_log_event: {
        Args: { p_event: string; p_token: string }
        Returns: Json
      }
      customer_page_points: { Args: { p_token: string }; Returns: Json }
      customer_page_register_push: {
        Args: {
          p_fcm_token: string
          p_platform: string
          p_subdomain: string
          p_token: string
        }
        Returns: Json
      }
      customer_page_resolve_link: {
        Args: { p_token: string }
        Returns: {
          created_at: string
          customer_phone_last10: string
          engage_expires_at: string
          id: string
          invoice_expires_at: string
          kind: string
          organization_id: string
          revoked_at: string | null
          sale_id: string | null
          token_hash: string
        }
        SetofOptions: {
          from: "*"
          to: "customer_links"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      customer_page_submit_feedback: {
        Args: {
          p_comment?: string
          p_rating: number
          p_tags?: string[]
          p_token: string
        }
        Returns: Json
      }
      dc_hide_mode_ready: { Args: Record<PropertyKey, never>; Returns: boolean }
      dc_only_mode_ready: { Args: Record<PropertyKey, never>; Returns: boolean }
      dc_only_user: { Args: { p_organization_id: string }; Returns: boolean }
      delete_child_rows_for_org: {
        Args: {
          p_child_table: string
          p_fk_column: string
          p_organization_id: string
          p_parent_table: string
        }
        Returns: number
      }
      delete_fee_receipt: {
        Args: { p_organization_id: string; p_receipt_id: string }
        Returns: undefined
      }
      delete_org_group: {
        Args: { p_organization_id: string }
        Returns: undefined
      }
      derive_sale_payment_status: {
        Args: {
          p_net_amount: number
          p_paid_amount: number
          p_payment_method?: string
        }
        Returns: string
      }
      detect_balance_adjustment_drift: {
        Args: { p_min_drift?: number; p_organization_id: string }
        Returns: {
          customer_id: string
          customer_name: string
          drift: number
          floating_adjustment_pool: number
          invoice_pending_sum: number
          ledger_closing: number
          opening_pending: number
        }[]
      }
      detect_orphan_purchase_stock: {
        Args: { p_organization_id?: string }
        Returns: {
          bill_number: string
          movements: number
          net_qty: number
          organization_id: string
          reference_id: string
        }[]
      }
      detect_settlement_drift: {
        Args: { p_organization_id?: string }
        Returns: {
          drifts_found: number
          org_id: string
        }[]
      }
      detect_stock_discrepancies: {
        Args: { p_organization_id: string }
        Returns: {
          barcode: string
          calculated_stock_qty: number
          color: string
          current_stock_qty: number
          discrepancy: number
          opening_qty: number
          pending_dc: number
          product_name: string
          purchase_returns: number
          purchases: number
          sale_returns: number
          sales: number
          size: string
          variant_id: string
        }[]
      }
      dispatch_app_allowed: { Args: { p_org: string }; Returns: boolean }
      dispatch_app_save: {
        Args: {
          p_action: string
          p_data?: Json
          p_id: string
          p_kind: string
          p_org: string
        }
        Returns: Json
      }
      dispatch_nightly_backups: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      dispatch_official_bulk: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      dispatch_owner_alerts: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      dispatch_weekly_offsite_backup: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      dispatch_whatsapp_auto: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      expire_customer_points: {
        Args: { p_customer_id?: string; p_organization_id: string }
        Returns: Json
      }
      field_sales_mobile_logins: {
        Args: { p_mobile: string; p_organization_id: string }
        Returns: string[]
      }
      find_products_by_name_key: {
        Args: { p_name: string; p_organization_id: string }
        Returns: {
          created_at: string
          id: string
          product_name: string
          total_stock: number
        }[]
      }
      fix_missing_mrp_for_org: { Args: { p_org_id: string }; Returns: number }
      fix_stock_discrepancies: {
        Args: { p_organization_id: string }
        Returns: {
          details: Json
          fixed_count: number
        }[]
      }
      format_sale_order_number: {
        Args: {
          p_no: number
          p_pad: number
          p_prefix: string
          p_suffix: string
        }
        Returns: string
      }
      generate_advance_number: {
        Args: { p_organization_id: string }
        Returns: string
      }
      generate_challan_number: {
        Args: { p_organization_id: string }
        Returns: string
      }
      generate_credit_note_number: {
        Args: { p_organization_id: string }
        Returns: string
      }
      generate_custom_pos_number: {
        Args: {
          p_format: string
          p_min_sequence?: number
          p_month: string
          p_organization_id: string
          p_year: string
        }
        Returns: string
      }
      generate_custom_sale_number: {
        Args: {
          p_format: string
          p_min_sequence?: number
          p_month: string
          p_organization_id: string
          p_year: string
        }
        Returns: string
      }
      generate_dc_number_atomic: {
        Args: { p_organization_id: string }
        Returns: string
      }
      generate_delivery_challan_number: {
        Args: { p_organization_id: string }
        Returns: string
      }
      generate_fee_receipt_number: {
        Args: {
          p_fy_end_year?: number
          p_fy_start_year?: number
          p_organization_id: string
        }
        Returns: string
      }
      generate_next_barcode: {
        Args: { p_organization_id: string }
        Returns: string
      }
      generate_next_barcode_shop: {
        Args: { p_organization_id: string }
        Returns: string
      }
      generate_next_barcodes: {
        Args: { p_count: number; p_organization_id: string }
        Returns: string[]
      }
      generate_pos_number: {
        Args: { p_organization_id: string }
        Returns: string
      }
      generate_pos_number_atomic: {
        Args: { p_organization_id: string }
        Returns: string
      }
      generate_purchase_bill_number:
        | {
            Args: { p_date?: string; p_organization_id?: string }
            Returns: string
          }
        | { Args: { p_organization_id: string }; Returns: string }
      generate_purchase_bill_number_atomic: {
        Args: { p_organization_id: string }
        Returns: string
      }
      generate_purchase_order_number: {
        Args: { p_organization_id: string }
        Returns: string
      }
      generate_purchase_return_number: {
        Args: { p_organization_id: string }
        Returns: string
      }
      generate_quotation_number: {
        Args: { p_organization_id: string }
        Returns: string
      }
      generate_receipt_number: {
        Args: { p_organization_id: string }
        Returns: string
      }
      generate_sale_number: {
        Args: { p_organization_id: string; p_prefix?: string }
        Returns: string
      }
      generate_sale_number_atomic: {
        Args: { p_organization_id: string; p_prefix?: string }
        Returns: string
      }
      generate_sale_order_number: {
        Args: { p_organization_id: string }
        Returns: string
      }
      generate_sale_return_number: {
        Args: { p_organization_id: string }
        Returns: string
      }
      generate_voucher_number: {
        Args: { p_date?: string; p_type: string }
        Returns: string
      }
      get_accounting_drift_report: {
        Args: { p_organization_id: string }
        Returns: {
          amount_total: number
          detail: string
          drift_type: string
          row_count: number
        }[]
      }
      get_accounts_dashboard_metrics: {
        Args: { p_month_end: string; p_month_start: string; p_org_id: string }
        Returns: Json
      }
      get_accounts_dashboard_stats: {
        Args: { p_org_id: string }
        Returns: Json
      }
      get_all_shops_whatsapp_health: {
        Args: { p_date?: string; p_organization_id: string }
        Returns: {
          builtin_number: string
          builtin_status: string
          builtin_status_at: string
          delivered_count: number
          failed_count: number
          integration_on: boolean
          last_error: string
          last_failed_at: string
          last_ok_at: string
          organization_id: string
          organization_name: string
          pending_count: number
          read_count: number
          send_provider: string
          sent_count: number
          total_count: number
        }[]
      }
      get_app_timing_summary: {
        Args: { p_days?: number }
        Returns: {
          last_at: string
          max_ms: number
          median_ms: number
          metric: string
          organization_id: string
          organization_name: string
          p95_ms: number
          samples: number
          screen: string
        }[]
      }
      get_bank_account_statement: {
        Args: {
          p_bank_account_id: string
          p_from_date: string
          p_org_id: string
          p_to_date: string
        }
        Returns: {
          bank_account_id: string
          created_at: string
          credit_amount: number
          debit_amount: number
          description: string
          doc_number: string
          entry_date: string
          journal_entry_id: string
          line_seq: number
          party_name: string
          payment_method: string
          reference_id: string
          reference_type: string
          running_balance: number
        }[]
      }
      get_barcode_letter_series: {
        Args: { p_organization_id: string; p_prefix?: string }
        Returns: Json
      }
      get_brand_performance: {
        Args: { p_end_date?: string; p_org_id: string; p_start_date?: string }
        Returns: {
          brand: string
          cost: number
          current_stock_value: number
          gross_profit: number
          product_count: number
          profit_margin_pct: number
          return_qty: number
          return_rate_pct: number
          revenue: number
          units_sold: number
        }[]
      }
      get_business_overview: {
        Args: {
          p_compare_from: string
          p_compare_to: string
          p_from: string
          p_hide_dc?: boolean
          p_org_id: string
          p_to: string
        }
        Returns: Json
      }
      get_category_performance: {
        Args: { p_end_date?: string; p_org_id: string; p_start_date?: string }
        Returns: {
          category: string
          cost: number
          gross_profit: number
          product_count: number
          profit_margin_pct: number
          revenue: number
          sell_through_rate: number
          stock_value: number
          units_sold: number
        }[]
      }
      get_customer_analysis: {
        Args: {
          p_compare_from: string
          p_compare_to: string
          p_from: string
          p_hide_dc?: boolean
          p_org_id: string
          p_to: string
        }
        Returns: Json
      }
      get_customer_financial_snapshot: {
        Args: { p_customer_id: string; p_organization_id: string }
        Returns: {
          advance_available: number
          cn_available_total: number
          cn_pending_count: number
          gross_outstanding_dr: number
          net_position: number
          outstanding_dr: number
        }[]
      }
      get_customer_financial_snapshot_all: {
        Args: { p_organization_id: string }
        Returns: {
          advance_available: number
          cn_available_total: number
          cn_pending_count: number
          customer_id: string
          gross_outstanding_dr: number
          net_position: number
          outstanding_dr: number
        }[]
      }
      get_customer_financial_snapshot_batch: {
        Args: { p_customer_ids: string[]; p_organization_id: string }
        Returns: {
          advance_available: number
          cn_available_total: number
          cn_pending_count: number
          customer_id: string
          gross_outstanding_dr: number
          net_position: number
          outstanding_dr: number
        }[]
      }
      get_customer_group_members: {
        Args: { p_group: string; p_hide_dc?: boolean; p_org_id: string }
        Returns: {
          area: string
          bills_12m: number
          customer_id: string
          customer_name: string
          last_day: string
          phone: string
          sales_12m: number
          sales_all: number
        }[]
      }
      get_customer_last_activity: {
        Args: { p_organization_id: string }
        Returns: {
          customer_id: string
          last_order_date: string
          last_payment_date: string
        }[]
      }
      get_customer_ledger_anomalies: {
        Args: Record<PropertyKey, never>
        Returns: {
          advance_drift_amount: number
          advance_drift_count: number
          discount_drift_amount: number
          discount_drift_count: number
          ghost_receipts_amount: number
          ghost_receipts_count: number
          mistagged_receipts_amount: number
          mistagged_receipts_count: number
          null_ref_receipts_amount: number
          null_ref_receipts_count: number
          organization_id: string
          organization_name: string
          overpaid_amount: number
          overpaid_count: number
          paid_drift_amount: number
          paid_drift_count: number
        }[]
      }
      get_customer_ledger_statement: {
        Args: {
          p_customer_id: string
          p_end_date?: string
          p_organization_id: string
          p_start_date?: string
        }
        Returns: {
          credit: number
          debit: number
          id: string
          particulars: string
          running_balance: number
          transaction_date: string
          voucher_no: string
          voucher_type: string
        }[]
      }
      get_customer_open_invoice_counts: {
        Args: { p_organization_id: string }
        Returns: {
          customer_id: string
          open_invoice_count: number
        }[]
      }
      get_customer_party_balances: {
        Args: { p_organization_id: string; p_search?: string }
        Returns: {
          advance_available: number
          customer_id: string
          customer_name: string
          direction: string
          net_position: number
          net_receivable: number
          signed_balance: number
          total_cr: number
          total_dr: number
        }[]
      }
      get_customer_party_balances_all: {
        Args: { p_organization_id: string; p_search?: string }
        Returns: Json
      }
      get_customer_segment_counts: {
        Args: { p_org_id: string }
        Returns: {
          lost_count: number
          regular_count: number
          risk_count: number
          vip_count: number
        }[]
      }
      get_customer_segment_index: {
        Args: { p_org_id: string }
        Returns: {
          customer_id: string
          last_sale_date: string
          order_count: number
          revenue: number
          segment: string
        }[]
      }
      get_customer_true_outstanding: {
        Args: { p_customer_id: string; p_organization_id: string }
        Returns: number
      }
      get_dashboard_purchase_summary: {
        Args: { p_from_day?: string; p_org_id: string }
        Returns: {
          bill_count: number
          organization_id: string
          purchase_day: string
          total_items_purchased: number
          total_paid_amount: number
          total_pending_amount: number
          total_purchase_amount: number
        }[]
      }
      get_dashboard_stock_summary: {
        Args: { p_org_id: string }
        Returns: {
          organization_id: string
          total_sale_value: number
          total_stock_qty: number
          total_stock_value: number
          total_variant_count: number
        }[]
      }
      get_deleted_cn_adjust_without_sra_digest: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      get_delivery_dashboard_summary: {
        Args: { p_days?: number; p_org_id: string }
        Returns: Json
      }
      get_erp_dashboard_stats: {
        Args: {
          p_end_date: string
          p_hide_dc?: boolean
          p_org_id: string
          p_start_date: string
        }
        Returns: Json
      }
      get_expense_by_category: {
        Args: { p_from_date: string; p_org_id: string; p_to_date: string }
        Returns: Json
      }
      get_expiry_report: {
        Args: { p_org_id: string; p_within_days?: number }
        Returns: {
          barcode: string
          batch_no: string
          bill_number: string
          brand: string
          cost_value: number
          days_left: number
          expiry_date: string
          lot_qty: number
          product_name: string
          purchase_bill_id: string
          purchase_date: string
          size: string
          supplier_name: string
          unit_cost: number
          variant_id: string
        }[]
      }
      get_field_sales_customer_scope: {
        Args: { p_org_id: string }
        Returns: Json
      }
      get_gl_account_ledger: {
        Args: {
          p_account_id: string
          p_from_date: string
          p_org_id: string
          p_party_id?: string
          p_to_date: string
        }
        Returns: {
          created_at: string
          credit_amount: number
          debit_amount: number
          description: string
          entry_date: string
          journal_entry_id: string
          journal_line_id: string
          line_seq: number
          party_id: string
          party_name_snapshot: string
          party_type: string
          reference_id: string
          reference_type: string
          running_balance: number
        }[]
      }
      get_gl_trial_balance: {
        Args: { p_from_date: string; p_org_id: string; p_to_date: string }
        Returns: {
          account_code: string
          account_group: string
          account_id: string
          account_name: string
          account_type: string
          movement_credit: number
          movement_debit: number
          trial_credit: number
          trial_debit: number
        }[]
      }
      get_godown_stock: {
        Args: {
          p_godown_id: string
          p_limit: number
          p_offset: number
          p_organization_id: string
          p_search: string
        }
        Returns: {
          barcode: string
          brand: string
          category: string
          color: string
          product_id: string
          product_name: string
          qty: number
          rate: number
          shop_qty: number
          size: string
          stock_value: number
          total_count: number
          uom: string
          variant_id: string
        }[]
      }
      get_godown_summary: {
        Args: { p_organization_id: string }
        Returns: {
          godown_id: string
          items: number
          qty: number
          short_items: number
          stock_value: number
        }[]
      }
      get_gst_summary: {
        Args: {
          p_from_date: string
          p_organization_id: string
          p_to_date: string
        }
        Returns: {
          cgst_amount: number
          gst_percent: number
          igst_amount: number
          invoice_count: number
          sgst_amount: number
          taxable_amount: number
          total_amount: number
        }[]
      }
      get_invariant_digest: {
        Args: { p_date?: string }
        Returns: {
          check_name: string
          delta: number
          organization_id: string
          organization_name: string
          prev_count: number
          total_detail: number
          violation_count: number
        }[]
      }
      get_invoice_dashboard_stats: {
        Args: {
          p_customer_id?: string
          p_date_from?: string
          p_date_to?: string
          p_filters?: Json
          p_organization_id: string
          p_search?: string
        }
        Returns: Json
      }
      get_item_sales_summary: {
        Args: {
          p_customer_name?: string
          p_end_date: string
          p_organization_id: string
          p_start_date: string
        }
        Returns: Json
      }
      get_latest_stock_drift: {
        Args: Record<PropertyKey, never>
        Returns: {
          drift_units: number
          drift_variants: number
          duration_ms: number
          error: string
          organization_id: string
          organization_name: string
          previous_drift_variants: number
          run_at: string
          top_drift: Json
          variants_checked: number
        }[]
      }
      get_low_stock_alerts: {
        Args: { p_org_id: string; p_threshold?: number }
        Returns: {
          avg_daily_sales: number
          barcode: string
          brand: string
          category: string
          color: string
          current_stock: number
          days_of_stock_left: number
          last_purchase_date: string
          primary_supplier: string
          product_id: string
          product_name: string
          size: string
          variant_id: string
        }[]
      }
      get_mfg_fabric_stock: {
        Args: { p_organization_id: string }
        Returns: {
          barcode: string
          color: string
          is_roll: boolean
          meters_left: number
          meters_purchased_in_stock: number
          meters_used: number
          product_id: string
          product_name: string
          pur_price: number
          roll_meters: number
          rolls_in_stock: number
          stock_value: number
          variant_id: string
        }[]
      }
      get_mfg_workshop_stock: {
        Args: { p_organization_id: string }
        Returns: {
          balance: number
          balance_value: number
          barcode: string
          color: string
          issued: number
          job_amount: number
          last_date: string
          product_id: string
          product_name: string
          ready: number
          ready_value: number
          returned: number
          size: string
          used: number
          variant_id: string
          wasted: number
          workshop_id: string
        }[]
      }
      get_net_profit_aggregates: {
        Args: { p_from_date: string; p_org_id: string; p_to_date: string }
        Returns: Json
      }
      get_net_profit_kpis: {
        Args: {
          p_from_date: string
          p_hide_dc?: boolean
          p_org_id: string
          p_to_date: string
        }
        Returns: Json
      }
      get_org_group: { Args: { p_organization_id: string }; Returns: Json }
      get_org_group_barcodes: {
        Args: { p_organization_id: string }
        Returns: Json
      }
      get_org_group_stock: {
        Args: { p_organization_id: string }
        Returns: Json
      }
      get_org_group_whatsapp: {
        Args: { p_organization_id: string }
        Returns: Json
      }
      get_org_moved_to_slug: { Args: { p_slug: string }; Returns: string }
      get_org_public_info: { Args: { p_slug: string }; Returns: Json }
      get_org_push_subscriptions: {
        Args: { p_organization_id: string }
        Returns: {
          confirmed_at: string
          created_at: string
          customer_id: string
          customer_phone_last10: string
          id: string
          inactive_reason: string
          last_seen_at: string
          receives_invoices: boolean
          status: string
        }[]
      }
      get_org_whatsapp_stats: {
        Args: { p_end_date?: string; p_start_date?: string }
        Returns: {
          delivered_count: number
          failed_count: number
          organization_id: string
          organization_name: string
          pending_count: number
          read_count: number
          sent_count: number
          total_count: number
        }[]
      }
      get_organization_login_history: {
        Args: { p_limit?: number; p_org_id: string }
        Returns: {
          logged_in_at: string
          user_email: string
        }[]
      }
      get_organization_receivables_summary: {
        Args: { p_organization_id: string }
        Returns: {
          advance_available: number
          customer_count: number
          customer_credit_pool_cr: number
          customers_in_credit: number
          customers_owing: number
          gross_receivable_dr: number
          net_receivable: number
          total_sales: number
        }[]
      }
      get_organization_supplier_payable_summary: {
        Args: { p_organization_id: string }
        Returns: {
          credit_notes: number
          net_outstanding: number
          open_bills: number
          paid_via_bill: number
          paid_via_vouchers: number
          supplier_count: number
        }[]
      }
      get_orphaned_products: {
        Args: { p_organization_id: string }
        Returns: {
          brand: string
          category: string
          created_at: string
          product_id: string
          product_name: string
          reason: string
          total_stock: number
          user_cancelled_at: string
        }[]
      }
      get_outstanding_aging: {
        Args: { p_organization_id: string }
        Returns: {
          age_current: number
          age_d30: number
          age_d60: number
          age_d90: number
          age_d90plus: number
          customer_id: string
          customer_name: string
          due_current: number
          due_d30: number
          due_d60: number
          due_d90: number
          due_d90plus: number
          invoice_count: number
          max_overdue_days: number
          oldest_days: number
          phone: string
          total_outstanding: number
        }[]
      }
      get_outstanding_summary: { Args: { p_org_id: string }; Returns: Json }
      get_owner_sales_summary: {
        Args: { p_end: string; p_organization_id: string; p_start: string }
        Returns: Json
      }
      get_payment_gateway_secret_status: {
        Args: { p_org_id: string }
        Returns: {
          has_phonepe_salt_key: boolean
          has_razorpay_key_secret: boolean
          has_razorpay_webhook_secret: boolean
        }[]
      }
      get_pending_gl_backfill_counts: {
        Args: { p_org_id: string }
        Returns: Json
      }
      get_pending_sale_order_items: {
        Args: { p_from?: string; p_org_id: string; p_to?: string }
        Returns: {
          acceptance_status: string
          barcode: string
          brand: string
          category: string
          color: string
          created_by: string
          customer_id: string
          customer_name: string
          customer_phone: string
          expected_delivery_date: string
          fulfilled_qty: number
          gst_percent: number
          hsn_code: string
          last_pur_price: number
          line_id: string
          on_po_qty: number
          order_date: string
          order_id: string
          order_number: string
          order_qty: number
          order_status: string
          pending_qty: number
          product_id: string
          product_name: string
          salesman: string
          size: string
          stock_qty: number
          supplier_id: string
          supplier_name: string
          unit_price: number
          variant_id: string
        }[]
      }
      get_platform_shop_errors: {
        Args: { p_hours?: number }
        Returns: {
          errors: number
          last_at: string
          last_message: string
          operation: string
          organization_id: string
          shop: string
          users: number
        }[]
      }
      get_pnl_aggregates: {
        Args: { p_from_date: string; p_org_id: string; p_to_date: string }
        Returns: Json
      }
      get_pos_dashboard_stats: {
        Args: {
          p_customer_id?: string
          p_date_from?: string
          p_date_to?: string
          p_filters?: Json
          p_organization_id: string
          p_search?: string
        }
        Returns: Json
      }
      get_product_catalog_page: {
        Args: {
          p_category?: string
          p_hide_dc?: boolean
          p_max_price?: number
          p_min_price?: number
          p_org_id: string
          p_page?: number
          p_page_size?: number
          p_product_type?: string
          p_search?: string
          p_size_group_id?: string
          p_stock_level?: string
        }
        Returns: {
          brand: string
          category: string
          color: string
          default_pur_price: number
          default_sale_price: number
          gst_per: number
          hsn_code: string
          image_url: string
          product_id: string
          product_name: string
          product_type: string
          size_group_id: string
          status: string
          style: string
          total_count: number
          total_stock: number
          user_cancelled_at: string
          variant_count: number
        }[]
      }
      get_product_color_cards: {
        Args: {
          p_brand?: string
          p_category?: string
          p_color?: string
          p_limit?: number
          p_offset?: number
          p_only_missing?: boolean
          p_org_id: string
          p_photo?: string
          p_search?: string
        }
        Returns: {
          all_count: number
          brand: string
          brand_count: number
          category: string
          color: string
          image_url: string
          photo_count: number
          product_count: number
          product_id: string
          product_ids: string[]
          product_image_url: string
          product_name: string
          sizes: string
          stock_qty: number
          style: string
          total_count: number
          with_photo_count: number
        }[]
      }
      get_product_color_filter_options: {
        Args: { p_org_id: string }
        Returns: {
          cards: number
          kind: string
          value: string
        }[]
      }
      get_product_dashboard_stats: {
        Args: {
          p_category?: string
          p_hide_dc?: boolean
          p_max_price?: number
          p_min_price?: number
          p_org_id: string
          p_product_type?: string
          p_search?: string
          p_size_group_id?: string
          p_stock_level?: string
        }
        Returns: Json
      }
      get_product_filter_options: { Args: { p_org_id: string }; Returns: Json }
      get_product_performance: {
        Args: { p_end_date?: string; p_org_id: string; p_start_date?: string }
        Returns: {
          brand: string
          category: string
          cost: number
          current_stock: number
          days_since_sold: number
          gross_profit: number
          last_sold_date: string
          net_revenue: number
          product_id: string
          product_name: string
          profit_margin_pct: number
          return_amount: number
          return_qty: number
          revenue: number
          stock_value: number
          style: string
          units_sold: number
        }[]
      }
      get_product_relations: {
        Args: { p_product_id: string }
        Returns: {
          record_count: number
          relation_type: string
          sample_references: string[]
        }[]
      }
      get_product_wise_stock_filter_options: {
        Args: { p_org_id: string }
        Returns: Json
      }
      get_product_wise_stock_report: {
        Args: {
          p_barcode?: string
          p_brand?: string
          p_category?: string
          p_closing_stock?: string
          p_department?: string
          p_group_by?: string
          p_hide_dc?: boolean
          p_limit?: number
          p_offset?: number
          p_org_id: string
          p_search?: string
          p_supplier?: string
        }
        Returns: {
          brand: string
          category: string
          department: string
          group_key: string
          product_id: string
          purchase_value: number
          sale_value: number
          total_rows: number
          total_stock: number
        }[]
      }
      get_product_wise_stock_report_totals: {
        Args: {
          p_barcode?: string
          p_brand?: string
          p_category?: string
          p_closing_stock?: string
          p_department?: string
          p_group_by?: string
          p_hide_dc?: boolean
          p_org_id: string
          p_search?: string
          p_supplier?: string
        }
        Returns: {
          group_count: number
          purchase_value: number
          sale_value: number
          total_qty: number
        }[]
      }
      get_public_product_reviews: { Args: { p_slug: string }; Returns: Json }
      get_public_spin: { Args: { p_sale_id: string }; Returns: Json }
      get_public_storefront: { Args: { p_slug: string }; Returns: Json }
      get_public_storefront_customer_perks: {
        Args: { p_phone: string; p_slug: string }
        Returns: Json
      }
      get_public_storefront_shopper: {
        Args: { p_key: string; p_slug: string }
        Returns: Json
      }
      get_public_storefront_signals: { Args: { p_slug: string }; Returns: Json }
      get_public_website_product_details: {
        Args: { p_slug: string }
        Returns: Json
      }
      get_purchase_bill_dashboard_stats: {
        Args: {
          p_dc_filter?: string
          p_end_date?: string
          p_org_id: string
          p_payment_status_filter?: string
          p_start_date?: string
        }
        Returns: Json
      }
      get_purchase_bills_dashboard_page: {
        Args: {
          p_dc_filter?: string
          p_end_date?: string
          p_limit?: number
          p_offset?: number
          p_org_id: string
          p_payment_status_filter?: string
          p_search?: string
          p_sort_asc?: boolean
          p_start_date?: string
        }
        Returns: Json
      }
      get_purchase_summary: {
        Args: { p_end_date: string; p_org_id: string; p_start_date: string }
        Returns: Json
      }
      get_quotation_summary: { Args: { p_org_id: string }; Returns: Json }
      get_reorder_analysis: {
        Args: { p_category?: string; p_org_id: string; p_period_days?: number }
        Returns: {
          avg_daily_sales: number
          barcode: string
          brand: string
          category: string
          color: string
          current_stock: number
          days_of_stock_left: number
          last_purchase_date: string
          primary_supplier: string
          primary_supplier_id: string
          product_id: string
          product_name: string
          size: string
          suggested_reorder_qty: number
          variant_id: string
        }[]
      }
      get_review_photo_folder: { Args: { p_sale_id: string }; Returns: string }
      get_sale_items_gross_batch: {
        Args: { p_sale_ids: string[] }
        Returns: {
          items_gross: number
          sale_id: string
        }[]
      }
      get_sale_order_dashboard_stats: {
        Args: { p_organization_id: string }
        Returns: {
          confirmed: number
          conversion_rate: number
          partial: number
          pending: number
          pending_items: number
          pending_value: number
          total: number
          total_value: number
        }[]
      }
      get_sale_receipt_voucher_rows_batch: {
        Args: {
          p_customer_ids?: string[]
          p_organization_id: string
          p_sale_ids: string[]
          p_voucher_date_from?: string
          p_voucher_date_to?: string
        }
        Returns: {
          description: string
          discount_amount: number
          payment_method: string
          reference_id: string
          reference_type: string
          total_amount: number
        }[]
      }
      get_sales_daily_summary: {
        Args: { p_days?: number; p_org_id: string }
        Returns: {
          sale_count: number
          sale_day: string
          total_amount: number
        }[]
      }
      get_sales_invoice_dashboard_stats: {
        Args: {
          p_date_end?: string
          p_date_start?: string
          p_delivery_status?: string
          p_org_id: string
          p_payment_status?: string
          p_search?: string
        }
        Returns: Json
      }
      get_sales_report_summary: {
        Args: {
          p_customer_id?: string
          p_end_date?: string
          p_organization_id: string
          p_start_date?: string
        }
        Returns: Json
      }
      get_sales_summary: {
        Args: { p_end_date: string; p_org_id: string; p_start_date: string }
        Returns: Json
      }
      get_salesman_devices: {
        Args: { p_organization_id: string }
        Returns: {
          bound_at: string
          device_label: string
          extra_device_labels: string
          last_refused_at: string
          last_refused_label: string
          last_seen_at: string
          tracking_status: string
          tracking_status_at: string
          user_id: string
        }[]
      }
      get_salesman_live_locations: {
        Args: { p_organization_id: string }
        Returns: {
          accuracy_m: number
          employee_name: string
          lat: number
          lng: number
          points_today: number
          recorded_at: string
          source: string
          user_id: string
        }[]
      }
      get_salesman_location_trail: {
        Args: { p_day: string; p_organization_id: string; p_user_id: string }
        Returns: {
          accuracy_m: number
          lat: number
          lng: number
          recorded_at: string
        }[]
      }
      get_shop_chat_threads: {
        Args: { p_organization_id: string }
        Returns: {
          last_at: string
          last_body: string
          last_from_me: boolean
          name: string
          organization_id: string
          unread: number
        }[]
      }
      get_sibling_shops: {
        Args: { p_organization_id: string }
        Returns: {
          id: string
          name: string
          slug: string
        }[]
      }
      get_slow_moving_stock: {
        Args: { p_days_threshold?: number; p_org_id: string }
        Returns: {
          barcode: string
          brand: string
          category: string
          color: string
          current_stock: number
          days_since_sold: number
          last_purchase_date: string
          last_sold_date: string
          primary_supplier: string
          product_id: string
          product_name: string
          size: string
          stock_value: number
          total_sold_ever: number
          variant_id: string
        }[]
      }
      get_sold_variant_ids: {
        Args: { p_org_id: string }
        Returns: {
          product_id: string
          variant_id: string
        }[]
      }
      get_stock_at_time: {
        Args: { p_timestamp: string; p_variant_id: string }
        Returns: number
      }
      get_stock_at_time_batch: {
        Args: { p_timestamp: string; p_variant_ids: string[] }
        Returns: {
          stock_at_time: number
          variant_id: string
        }[]
      }
      get_stock_reconciliation: {
        Args: { p_organization_id: string }
        Returns: {
          barcode: string
          color: string
          drift: number
          opening_qty: number
          pending_dc: number
          product_name: string
          purchase_returns: number
          purchases: number
          recomputed_stock_qty: number
          sale_returns: number
          sales: number
          size: string
          stored_stock_qty: number
          variant_id: string
        }[]
      }
      get_stock_report: {
        Args: {
          p_brand?: string
          p_category?: string
          p_color?: string
          p_hide_dc?: boolean
          p_in_stock?: boolean
          p_limit?: number
          p_low_stock?: boolean
          p_low_stock_band?: boolean
          p_low_stock_threshold?: number
          p_offset?: number
          p_org_id: string
          p_product_name?: string
          p_search?: string
          p_size?: string
          p_style?: string
          p_supplier?: string
          p_supplier_invoice?: string
        }
        Returns: {
          barcode: string
          brand: string
          category: string
          color: string
          current_stock: number
          opening_qty: number
          product_name: string
          product_type: string
          pur_price: number
          purchase_qty: number
          purchase_return_qty: number
          sale_price: number
          sale_return_qty: number
          sales_qty: number
          size: string
          style: string
          total_rows: number
          uom: string
          variant_id: string
        }[]
      }
      get_stock_report_filter_options: {
        Args: { p_org_id: string }
        Returns: Json
      }
      get_stock_report_filtered_totals: {
        Args: {
          p_brand?: string
          p_category?: string
          p_color?: string
          p_hide_dc?: boolean
          p_in_stock?: boolean
          p_low_stock?: boolean
          p_low_stock_band?: boolean
          p_low_stock_threshold?: number
          p_org_id: string
          p_product_name?: string
          p_search?: string
          p_size?: string
          p_style?: string
          p_supplier?: string
          p_supplier_invoice?: string
        }
        Returns: Json
      }
      get_stock_report_totals: {
        Args: { p_hide_dc?: boolean; p_organization_id: string }
        Returns: Json
      }
      get_stock_transfer_shop_names: {
        Args: { p_organization_id: string }
        Returns: {
          id: string
          name: string
        }[]
      }
      get_stock_value: { Args: { p_org_id: string }; Returns: number }
      get_supplier_party_balances: {
        Args: { p_organization_id: string }
        Returns: {
          direction: string
          net_payable: number
          signed_balance: number
          supplier_id: string
          supplier_name: string
          total_cr: number
          total_dr: number
        }[]
      }
      get_supplier_performance: {
        Args: { p_end_date?: string; p_org_id: string; p_start_date?: string }
        Returns: {
          bill_count: number
          current_stock_value: number
          return_to_supplier: number
          sell_through_rate_pct: number
          supplier_id: string
          supplier_name: string
          total_purchased: number
          units_purchased: number
          units_sold: number
        }[]
      }
      get_team_chat_members: {
        Args: { p_organization_id: string }
        Returns: {
          last_at: string
          last_body: string
          last_from_me: boolean
          name: string
          role: string
          unread: number
          user_id: string
        }[]
      }
      get_transferred_price_gaps: {
        Args: { p_org_id: string; p_variant_ids: string[] }
        Returns: {
          accepted_at: string
          barcode: string
          product_name: string
          receiver_sale_price: number
          receiver_stock: number
          sender_sale_price: number
          size: string
          to_shop: string
          transfer_number: string
          variant_id: string
        }[]
      }
      get_trial_balance_aggregates: {
        Args: { p_as_of_date: string; p_org_id: string }
        Returns: Json
      }
      get_user_admin_manager_org_ids: {
        Args: { p_user_id: string }
        Returns: string[]
      }
      get_user_organization_ids: {
        Args: { user_id: string }
        Returns: string[]
      }
      get_variant_expiry_status: {
        Args: { p_org_id: string; p_variant_ids: string[] }
        Returns: {
          earliest_expiry: string
          next_lot_expiry: string
          variant_id: string
        }[]
      }
      get_variant_godown_qty: {
        Args: { p_organization_id: string; p_variant_ids: string[] }
        Returns: {
          godown_id: string
          qty: number
          variant_id: string
        }[]
      }
      get_wappconnect_instance_masked: {
        Args: { p_organization_id: string }
        Returns: string
      }
      get_whatsapp_reply_conversation_ids: {
        Args: { p_organization_id: string }
        Returns: string[]
      }
      get_whatsapp_unread_by_conversation: {
        Args: { p_organization_id: string }
        Returns: {
          conversation_id: string
          unread_count: number
        }[]
      }
      gl_auto_posting_on: { Args: { p_org: string }; Returns: boolean }
      gl_books_closed_before: { Args: { p_org: string }; Returns: string }
      gl_disable_auto_postings: {
        Args: { p_organization_id: string }
        Returns: undefined
      }
      gl_enable_auto_postings: {
        Args: { p_organization_id: string }
        Returns: Json
      }
      gl_ensure_account: {
        Args: {
          p_code: string
          p_group: string
          p_name: string
          p_org: string
          p_type: string
        }
        Returns: string
      }
      gl_post_balance_adjustment: {
        Args: { p_adjustment_id: string }
        Returns: undefined
      }
      gl_post_party_openings: {
        Args: { p_ids: string[]; p_party_type: string }
        Returns: number
      }
      gl_post_stock_day: {
        Args: { p_day: string; p_org: string }
        Returns: undefined
      }
      gl_stock_day_ref: {
        Args: { p_day: string; p_kind: string; p_org: string }
        Returns: string
      }
      gl_stock_movement_kind: {
        Args: { p_notes: string; p_type: string }
        Returns: string
      }
      godown_cancel_move: { Args: { p_move_id: string }; Returns: undefined }
      godown_doc_check: {
        Args: {
          p_doc_id: string
          p_godown_id: string
          p_lines: Json
          p_organization_id: string
          p_ref_type: string
        }
        Returns: Json
      }
      godown_ensure_main: {
        Args: { p_organization_id: string }
        Returns: string
      }
      godown_move_stock: {
        Args: {
          p_from_godown_id: string
          p_lines: Json
          p_move_date: string
          p_note: string
          p_organization_id: string
          p_ref_id: string
          p_ref_no: string
          p_ref_type: string
          p_to_godown_id: string
          p_transport: Json
        }
        Returns: Json
      }
      godown_save: {
        Args: {
          p_address: string
          p_code: string
          p_contact_name: string
          p_contact_phone: string
          p_id: string
          p_is_active: boolean
          p_name: string
          p_notes: string
          p_organization_id: string
          p_pincode: string
          p_supplier_id: string
          p_type: string
        }
        Returns: string
      }
      godown_sync_doc: {
        Args: { p_doc_id: string; p_godown_id: string; p_ref_type: string }
        Returns: Json
      }
      godown_sync_purchase_bill: {
        Args: { p_bill_id: string; p_godown_id: string }
        Returns: Json
      }
      hard_delete_document: {
        Args: { p_entity: string; p_id: string }
        Returns: Json
      }
      hard_delete_purchase_bill: {
        Args: { p_bill_id: string; p_user_id: string }
        Returns: Json
      }
      has_org_role: {
        Args: {
          org_id: string
          required_role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Returns: boolean
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      insert_customer_ledger_entry: {
        Args: {
          p_credit: number
          p_customer_id: string
          p_debit: number
          p_organization_id: string
          p_particulars: string
          p_transaction_date: string
          p_voucher_no: string
          p_voucher_type: string
        }
        Returns: undefined
      }
      invoice_reconcile_outstanding: {
        Args: {
          p_adv: number
          p_cash: number
          p_cn: number
          p_discount: number
          p_items_gross: number
          p_net_amount: number
          p_paid_residual: number
          p_sale_return_adj: number
        }
        Returns: number
      }
      is_entry_creator_or_admin: {
        Args: { _created_by: string; _organization_id: string }
        Returns: boolean
      }
      is_org_admin: {
        Args: { _org_id: string; _user_id: string }
        Returns: boolean
      }
      is_valid_gtin_or_imei: { Args: { p_code: string }; Returns: boolean }
      leads_app_allowed: { Args: { p_org: string }; Returns: boolean }
      leads_app_make_order: {
        Args: { p_customer?: string; p_org: string; p_quotation: string }
        Returns: Json
      }
      leads_app_mobile_taken: {
        Args: { p_mobile: string; p_org: string }
        Returns: Json
      }
      leads_app_quotation_sent: {
        Args: { p_note: string; p_org: string; p_quotation: string }
        Returns: undefined
      }
      leads_app_save_quotation: {
        Args: {
          p_header: Json
          p_items: Json
          p_lead: string
          p_org: string
          p_quotation?: string
        }
        Returns: Json
      }
      leads_own_only_orgs: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      link_pine_labs_payment: {
        Args: {
          p_organization_id: string
          p_sale_id: string
          p_sale_number: string
          p_transaction_id: string
        }
        Returns: boolean
      }
      link_sale_to_order_lines: {
        Args: { p_links: Json; p_org_id: string; p_sale_id: string }
        Returns: number
      }
      log_audit: {
        Args: {
          p_action: string
          p_entity_id?: string
          p_entity_type: string
          p_metadata?: Json
          p_new_values?: Json
          p_old_values?: Json
        }
        Returns: string
      }
      log_audit_safe: {
        Args: {
          p_action: string
          p_entity_id: string
          p_entity_type: string
          p_metadata: Json
          p_new_values: Json
          p_old_values: Json
        }
        Returns: undefined
      }
      log_security_event: {
        Args: {
          p_details: Json
          p_event_type: string
          p_organization_id: string
          p_user_id: string
        }
        Returns: undefined
      }
      login_attempts_rate_ok: {
        Args: { _identifier: string }
        Returns: boolean
      }
      make_packets: {
        Args: {
          p_from_variant_id: string
          p_lines: Json
          p_notes?: string
          p_organization_id: string
        }
        Returns: Json
      }
      mark_shop_chat_read: {
        Args: { p_organization_id: string; p_other_organization_id: string }
        Returns: number
      }
      mark_stale_backups: { Args: Record<PropertyKey, never>; Returns: number }
      mark_team_chat_read: {
        Args: { p_organization_id: string; p_other_user_id: string }
        Returns: number
      }
      mark_website_order_billed: {
        Args: { p_order_id: string; p_sale_id: string }
        Returns: boolean
      }
      merge_products: {
        Args: { p_source_product_id: string; p_target_product_id: string }
        Returns: Json
      }
      merge_suppliers: {
        Args: { p_source_supplier_id: string; p_target_supplier_id: string }
        Returns: Json
      }
      merge_two_products: {
        Args: {
          p_dry_run?: boolean
          p_org_id: string
          p_source_product_id: string
          p_target_product_id: string
        }
        Returns: Json
      }
      mfg_cancel_fabric_issue: {
        Args: { p_lot_roll_id: string }
        Returns: undefined
      }
      mfg_cancel_lot: { Args: { p_lot_id: string }; Returns: undefined }
      mfg_create_lot: {
        Args: {
          p_design_id: string
          p_end_bits_action: string
          p_finished_product_id: string
          p_lot_date: string
          p_notes: string
          p_organization_id: string
          p_sale_order_id: string
          p_sizes: Json
          p_stage_ids: string[]
        }
        Returns: string
      }
      mfg_finish_lot: {
        Args: {
          p_close: boolean
          p_cost_per_piece: number
          p_items: Json
          p_lot_id: string
        }
        Returns: undefined
      }
      mfg_issue_fabric: {
        Args: { p_lot_id: string; p_meters: number; p_variant_id: string }
        Returns: string
      }
      mfg_process_allowed: {
        Args: { p_kind: string; p_org: string; p_stage?: string }
        Returns: boolean
      }
      mfg_save_cutting: {
        Args: {
          p_cut: Json
          p_employee_id: string
          p_end_bits_action: string
          p_leftovers: Json
          p_lot_id: string
          p_rate: number
          p_supplier_id: string
          p_worker_name: string
          p_worker_type: string
        }
        Returns: undefined
      }
      mfg_save_packing: {
        Args: {
          p_cartons: number
          p_items: Json
          p_lot_id: string
          p_notes: string
          p_packed_by: string
          p_packed_date: string
          p_warehouse_location: string
        }
        Returns: string
      }
      mfg_set_packing_status: {
        Args: { p_note: string; p_packing_id: string; p_status: string }
        Returns: undefined
      }
      my_leads_employee_ids: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      net_sold_qty_for_variant: {
        Args: { p_variant_id: string }
        Returns: number
      }
      next_service_barcode: {
        Args: { p_organization_id: string }
        Returns: string
      }
      normalize_phone_last10: { Args: { p_phone: string }; Returns: string }
      normalize_product_brand_key: {
        Args: { p_brand: string }
        Returns: string
      }
      normalize_product_name_key: { Args: { p_name: string }; Returns: string }
      official_bulk_apply_statuses: {
        Args: { p_statuses: Json }
        Returns: {
          campaign_id: string
          organization_id: string
          phone: string
          recipient_id: string
        }[]
      }
      official_bulk_claim_campaign: {
        Args: { p_campaign_id: string; p_lease_seconds?: number }
        Returns: boolean
      }
      official_bulk_claim_recipients: {
        Args: { p_campaign_id: string; p_limit: number }
        Returns: {
          attempts: number
          id: string
          name: string
          phone: string
        }[]
      }
      official_bulk_day_usage: {
        Args: { p_organization_id: string }
        Returns: {
          frees_at: string
          used: number
        }[]
      }
      official_bulk_save_results: {
        Args: { p_campaign_id: string; p_results: Json }
        Returns: undefined
      }
      order_lines_change_text: {
        Args: { p_new: Json; p_old: Json }
        Returns: Json
      }
      org_allows_negative_stock: {
        Args: { p_org_id: string }
        Returns: boolean
      }
      org_barcode_group: { Args: { p_shop: string }; Returns: string }
      org_group_barcode_conflicts: {
        Args: { p_group_id: string; p_limit?: number }
        Returns: Json
      }
      org_group_barcode_first_free: {
        Args: { p_from: number; p_group_id: string }
        Returns: number
      }
      org_group_barcode_for_name: {
        Args: { p_organization_id: string; p_product_name: string }
        Returns: string
      }
      org_group_barcode_highest: {
        Args: { p_group_id: string }
        Returns: number
      }
      org_group_barcode_missing: {
        Args: { p_group_id: string }
        Returns: number
      }
      org_group_barcode_taken: {
        Args: { p_barcode: string; p_group_id: string }
        Returns: boolean
      }
      org_group_copy_suppliers: {
        Args: { p_group_id: string }
        Returns: number
      }
      org_group_initial_sync: {
        Args: {
          p_copy_customers: boolean
          p_copy_suppliers: boolean
          p_group_id: string
          p_points_new_orgs: string[]
        }
        Returns: Json
      }
      org_group_next_barcode: { Args: { p_group_id: string }; Returns: string }
      org_group_phone_key: { Args: { p_phone: string }; Returns: string }
      org_group_product_by_barcode: {
        Args: { p_barcode: string; p_load?: boolean; p_organization_id: string }
        Returns: Json
      }
      org_group_supplier_key: {
        Args: { p_gst: string; p_phone: string }
        Returns: string
      }
      org_group_supplier_name_key: { Args: { p_name: string }; Returns: string }
      org_group_whatsapp_follow: {
        Args: { p_group_id: string }
        Returns: number
      }
      org_group_whatsapp_release: {
        Args: { p_organization_ids: string[] }
        Returns: undefined
      }
      org_items_group: { Args: { p_shop: string }; Returns: string }
      org_stock_group: { Args: { p_shop: string }; Returns: string }
      peek_fee_receipt_number: {
        Args: {
          p_fy_end_year?: number
          p_fy_start_year?: number
          p_organization_id: string
        }
        Returns: string
      }
      peek_next_supplier_invoice_number: {
        Args: { p_organization_id: string }
        Returns: string
      }
      peek_sale_order_number: {
        Args: { p_organization_id: string }
        Returns: string
      }
      phone_purchase_bill: {
        Args: { p_bill_id: string; p_organization_id: string }
        Returns: Json
      }
      phone_purchase_bill_json: {
        Args: { p_already_saved: boolean; p_bill_id: string }
        Returns: Json
      }
      phone_purchase_bills: {
        Args: { p_limit?: number; p_organization_id: string }
        Returns: Json
      }
      phone_purchase_is_company_code: {
        Args: { p_code: string }
        Returns: boolean
      }
      phone_purchase_never_billed: {
        Args: { p_variant_id: string }
        Returns: boolean
      }
      phone_purchase_pick_size: {
        Args: {
          p_color: string
          p_keep_company: boolean
          p_mode: string
          p_mrp: number
          p_name_code: string
          p_organization_id: string
          p_product_id: string
          p_pur: number
          p_sale: number
          p_same_series: boolean
          p_scanned: string
          p_size: string
          p_used: string[]
          p_variant_id: string
        }
        Returns: string
      }
      phone_purchase_same_price: {
        Args: {
          p_mrp: number
          p_new_mrp: number
          p_new_sale: number
          p_sale: number
        }
        Returns: boolean
      }
      pine_labs_token_saved: {
        Args: { p_organization_id: string }
        Returns: boolean
      }
      planner_next_repeat_date: {
        Args: {
          after_date: string
          anchor: string
          every: number
          not_before: string
          unit: string
          until_date: string
        }
        Returns: string
      }
      platform_add_whatsapp_credits: {
        Args: {
          p_messages: number
          p_note?: string
          p_organization_id: string
          p_valid_until?: string
        }
        Returns: {
          balance: number
          last_topup_at: string | null
          organization_id: string
          updated_at: string
          used_count: number
          valid_until: string | null
        }
        SetofOptions: {
          from: "*"
          to: "whatsapp_message_credits"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      platform_assign_user_to_org: {
        Args: {
          p_caller_id?: string
          p_org_id: string
          p_role?: Database["public"]["Enums"]["app_role"]
          p_user_email: string
        }
        Returns: Json
      }
      platform_create_organization:
        | {
            Args: {
              p_admin_email?: string
              p_enabled_features?: string[]
              p_name: string
            }
            Returns: Json
          }
        | {
            Args: {
              p_admin_email?: string
              p_enabled_features?: string[]
              p_name: string
              p_organization_type?: string
            }
            Returns: Json
          }
      platform_whatsapp_chat: {
        Args: { p_limit?: number; p_organization_id: string; p_phone: string }
        Returns: {
          conversation_id: string
          customer_name: string
          delivered_at: string
          direction: string
          id: string
          message_text: string
          message_type: string
          read_at: string
          sent_at: string
          status: string
          wamid: string
        }[]
      }
      platform_whatsapp_inbox: {
        Args: { p_limit?: number; p_organization_id?: string }
        Returns: {
          answer_at: string
          answer_status: string
          answer_text: string
          answer_type: string
          conversation_id: string
          customer_name: string
          customer_phone: string
          more: boolean
          organization_id: string
          reply_at: string
          reply_text: string
          reply_type: string
          unread_count: number
        }[]
      }
      platform_whatsapp_shop_activity: {
        Args: Record<PropertyKey, never>
        Returns: {
          campaigns_running: number
          campaigns_total: number
          chats_total: number
          failed_30d: number
          last_campaign_at: string
          last_campaign_name: string
          last_campaign_status: string
          last_reply_at: string
          last_sender_number: string
          optouts_total: number
          organization_id: string
          sent_30d: number
          unread_total: number
        }[]
      }
      post_journal_reversal_for_voucher_ref: {
        Args: { p_org: string; p_voucher_id: string }
        Returns: undefined
      }
      preview_fix_missing_mrp_cross_org_for_org: {
        Args: { p_org_id: string }
        Returns: {
          current_mrp: number
          purchase_item_id: string
          target_mrp: number
          variant_org: string
        }[]
      }
      preview_fix_missing_mrp_for_org: {
        Args: { p_org_id: string }
        Returns: {
          current_mrp: number
          purchase_item_id: string
          target_mrp: number
        }[]
      }
      purge_all_old_backup_logs: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      purge_journals_for_voucher_ref: {
        Args: { p_org: string; p_voucher_id: string }
        Returns: undefined
      }
      purge_old_audit_logs: { Args: Record<PropertyKey, never>; Returns: Json }
      purge_old_backup_logs: {
        Args: { p_days: number; p_org_id: string }
        Returns: number
      }
      purge_old_salesman_locations: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      push_track: {
        Args: { p_event: string; p_message_id: string }
        Returns: Json
      }
      recompute_customer_advances_used: {
        Args: { p_customer_id: string; p_organization_id: string }
        Returns: undefined
      }
      reconcile_customer_balance: {
        Args: { p_customer_id: string; p_organization_id: string }
        Returns: {
          amount: number
          detail: string
          source: string
        }[]
      }
      reconcile_customer_balance_v2: {
        Args: { p_customer_id: string; p_organization_id: string }
        Returns: {
          amount: number
          detail: string
          source: string
        }[]
      }
      reconcile_customer_balances: {
        Args: { p_organization_id: string }
        Returns: {
          advance_available: number
          calculated_balance: number
          customer_id: string
          customer_name: string
          notes: string
          phone: string
          total_advance_used: number
          total_advances: number
          total_cash_payments: number
          total_invoices: number
          total_refunds_paid: number
          total_sale_returns: number
        }[]
      }
      reconcile_variant_stock_qty: {
        Args: { p_variant_id: string }
        Returns: Json
      }
      reconcile_variant_stock_qty_shop: {
        Args: { p_variant_id: string }
        Returns: Json
      }
      record_app_timings: {
        Args: { p_org_id: string; p_rows: Json }
        Returns: number
      }
      record_login_attempt: {
        Args: {
          p_attempt_type: string
          p_identifier: string
          p_success?: boolean
        }
        Returns: Json
      }
      record_online_payment_receipt: {
        Args: {
          p_amount: number
          p_gateway_payment_id: string
          p_org_id: string
          p_payment_link_id: string
          p_payment_method?: string
        }
        Returns: string
      }
      record_salesman_locations: {
        Args: {
          p_device_id?: string
          p_organization_id: string
          p_points: Json
        }
        Returns: number
      }
      record_stock_wastage: {
        Args: { p_lines: Json; p_notes?: string; p_organization_id: string }
        Returns: Json
      }
      record_user_screen_time: {
        Args: { p_org_id: string; p_rows: Json }
        Returns: number
      }
      recycle_unsaved_purchase_products: {
        Args: { p_organization_id: string; p_product_ids: string[] }
        Returns: number
      }
      redeem_spin_code: {
        Args: { p_code: string; p_org: string; p_sale_id: string }
        Returns: boolean
      }
      refresh_bulk_whatsapp_counts: {
        Args: { p_campaign_id: string }
        Returns: undefined
      }
      reject_stock_transfer: {
        Args: { p_reason?: string; p_transfer_id: string }
        Returns: Json
      }
      release_sale_credit: { Args: { p_sale_id: string }; Returns: Json }
      rename_product_attribute_value: {
        Args: {
          p_apply_to_items?: boolean
          p_kind: string
          p_new: string
          p_old: string
          p_organization_id: string
        }
        Returns: Json
      }
      rename_sale_number: {
        Args: { p_new_number: string; p_sale_id: string }
        Returns: string
      }
      repack_stock: {
        Args: {
          p_from_qty: number
          p_from_variant_id: string
          p_notes?: string
          p_organization_id: string
          p_packing_cost?: number
          p_to_qty: number
          p_to_variant_id: string
        }
        Returns: Json
      }
      repair_customer_floating_adjustments: {
        Args: {
          p_customer_id: string
          p_dry_run?: boolean
          p_organization_id: string
        }
        Returns: {
          action: string
          amount: number
          reference_id: string
          reference_label: string
          reference_type: string
          voucher_id: string
        }[]
      }
      report_salesman_tracking_status: {
        Args: {
          p_device_id: string
          p_organization_id: string
          p_status: string
        }
        Returns: boolean
      }
      reset_organization_data: {
        Args: {
          p_confirmation_name: string
          p_mode?: string
          p_organization_id: string
          p_performed_by: string
          p_zero_opening_balances?: boolean
        }
        Returns: Json
      }
      reset_salesman_device: {
        Args: { p_organization_id: string; p_user_id: string }
        Returns: boolean
      }
      reset_stock_from_transactions: {
        Args: { p_organization_id: string }
        Returns: {
          details: Json
          fixed_count: number
        }[]
      }
      reset_stock_from_transactions_shop: {
        Args: { p_organization_id: string }
        Returns: {
          details: Json
          fixed_count: number
        }[]
      }
      resolve_ledger_customer_id: {
        Args: {
          p_org: string
          p_reference_id: string
          p_reference_type: string
        }
        Returns: string
      }
      resolve_organization_by_public_slug: {
        Args: { p_slug: string }
        Returns: {
          id: string
          name: string
          slug: string
        }[]
      }
      resolve_purchase_line_existing_barcode: {
        Args: {
          p_barcode: string
          p_line_number?: number
          p_organization_id: string
          p_product_id: string
          p_size?: string
          p_sku_id: string
        }
        Returns: {
          product_id: string
          rematched: boolean
          sku_id: string
        }[]
      }
      restore_linked_returns_after_credit_release: {
        Args: { p_sale_id: string }
        Returns: undefined
      }
      restore_purchase_bill: { Args: { p_bill_id: string }; Returns: undefined }
      restore_purchase_return: {
        Args: { p_return_id: string }
        Returns: undefined
      }
      restore_quotation: {
        Args: { p_quotation_id: string }
        Returns: undefined
      }
      restore_sale: { Args: { p_sale_id: string }; Returns: undefined }
      restore_sale_order: { Args: { p_order_id: string }; Returns: undefined }
      restore_sale_return: { Args: { p_return_id: string }; Returns: undefined }
      restore_voucher: { Args: { p_voucher_id: string }; Returns: undefined }
      reverse_stock_wastage: {
        Args: { p_doc_number: string; p_organization_id: string }
        Returns: Json
      }
      reverse_unscanned_stock_settlement: {
        Args: { p_organization_id: string; p_run_id: string }
        Returns: Json
      }
      review_photo_upload_allowed: {
        Args: { p_name: string }
        Returns: boolean
      }
      run_nightly_balance_reconciliation: {
        Args: { p_organization_id?: string }
        Returns: Json
      }
      run_nightly_stock_drift_check: {
        Args: { p_organization_id?: string }
        Returns: number
      }
      sale_lines_change_text: {
        Args: { p_new: Json; p_old: Json }
        Returns: Json
      }
      sale_order_links_apply: {
        Args: { p_back: boolean; p_sale_id: string }
        Returns: undefined
      }
      sale_order_number_live_max: {
        Args: { p_organization_id: string; p_prefix: string; p_suffix: string }
        Returns: number
      }
      sale_order_number_parts: {
        Args: { p_organization_id: string }
        Returns: Record<string, unknown>
      }
      sale_settlement_tolerance: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      sales_in_id_list: {
        Args: { p_ids: string[]; p_organization_id: string }
        Returns: {
          ack_date: string | null
          ack_no: string | null
          b2b_details: Json | null
          cancelled_at: string | null
          cancelled_by: string | null
          cancelled_reason: string | null
          card_amount: number | null
          cash_amount: number | null
          client_request_id: string | null
          created_at: string
          created_by: string | null
          credit_applied: number | null
          credit_note_amount: number | null
          credit_note_id: string | null
          customer_address: string | null
          customer_email: string | null
          customer_id: string | null
          customer_name: string
          customer_phone: string | null
          debit_note_details: Json | null
          deleted_at: string | null
          deleted_by: string | null
          delivered_at: string | null
          delivery_status: string | null
          discount_amount: number
          dispatch_staff: string | null
          dispatch_staff_id: string | null
          dispatch_started_at: string | null
          due_date: string | null
          einvoice_error: string | null
          einvoice_qr_code: string | null
          einvoice_status: string | null
          einvoice_test_mode: boolean | null
          finance_amount: number
          flat_discount_amount: number
          flat_discount_percent: number
          gross_amount: number
          held_cart_data: Json | null
          id: string
          invoice_type: string | null
          irn: string | null
          is_cancelled: boolean
          is_cod: boolean
          is_dc_bill: boolean
          journal_error: string | null
          journal_status: string
          legacy_paid_baseline: number
          net_amount: number
          notes: string | null
          organization_id: string
          other_charges: number | null
          paid_amount: number | null
          payment_date: string | null
          payment_method: string
          payment_status: string
          payment_term: string | null
          points_redeemed_amount: number | null
          pos_counter: string | null
          pos_shift_id: string | null
          print_firm: string | null
          refund_amount: number | null
          round_off: number
          sale_date: string
          sale_number: string
          sale_return_adjust: number | null
          sale_type: string
          salesman: string | null
          shipping_address: string | null
          shipping_instructions: string | null
          shop_name: string | null
          signed_invoice: string | null
          signed_qr_code: string | null
          tax_type: string
          terms_conditions: string | null
          total_qty: number | null
          updated_at: string
          upi_amount: number | null
        }[]
        SetofOptions: {
          from: "*"
          to: "sales"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      salesman_update_sale_order: {
        Args: { p_header: Json; p_lines: Json; p_order_id: string }
        Returns: Json
      }
      save_document_with_lines: {
        Args: {
          p_document_id: string
          p_header: Json
          p_kind: string
          p_lines: Json
          p_organization_id: string
        }
        Returns: Json
      }
      save_org_group: {
        Args: {
          p_name: string
          p_organization_id: string
          p_share_customers: boolean
          p_share_points: boolean
          p_share_suppliers: boolean
          p_shop_ids: string[]
        }
        Returns: Json
      }
      save_payment_gateway_secrets: {
        Args: {
          p_org_id: string
          p_phonepe_salt_index?: string
          p_phonepe_salt_key?: string
          p_razorpay_key_secret?: string
          p_razorpay_webhook_secret?: string
        }
        Returns: undefined
      }
      save_phone_purchase: {
        Args: {
          p_bill: Json
          p_items: Json
          p_organization_id: string
          p_products: Json
        }
        Returns: Json
      }
      save_pine_labs_token: {
        Args: { p_organization_id: string; p_security_token: string }
        Returns: undefined
      }
      save_purchase_bill_with_items_atomic: {
        Args: { p_bill: Json; p_items: Json; p_organization_id: string }
        Returns: Json
      }
      save_return_with_items_atomic: {
        Args: {
          p_header: Json
          p_items: Json
          p_kind: string
          p_organization_id: string
        }
        Returns: Json
      }
      save_sale_with_items_atomic: {
        Args: { p_items: Json; p_organization_id: string; p_sale: Json }
        Returns: Json
      }
      save_sale_with_items_numbered: {
        Args: {
          p_items: Json
          p_numbering: Json
          p_organization_id: string
          p_sale: Json
        }
        Returns: Json
      }
      scan_stock_alerts_all_orgs: {
        Args: Record<PropertyKey, never>
        Returns: {
          new_alerts: number
          org_name: string
          organization_id: string
          resolved_alerts: number
          updated_alerts: number
        }[]
      }
      scan_stock_alerts_for_org: {
        Args: { p_organization_id: string }
        Returns: {
          new_alerts: number
          resolved_alerts: number
          updated_alerts: number
        }[]
      }
      search_invoice_sale_ids: {
        Args: {
          p_date_from?: string
          p_date_to?: string
          p_limit?: number
          p_org_id: string
          p_search: string
        }
        Returns: {
          sale_id: string
        }[]
      }
      search_line_item_sale_ids: {
        Args: {
          p_date_from?: string
          p_date_to?: string
          p_limit?: number
          p_org_id: string
          p_sale_types?: string[]
          p_search: string
        }
        Returns: {
          sale_id: string
        }[]
      }
      search_pos_sale_ids: {
        Args: {
          p_date_from?: string
          p_date_to?: string
          p_limit?: number
          p_org_id: string
          p_search: string
        }
        Returns: {
          sale_id: string
        }[]
      }
      search_purchase_bill_ids: {
        Args: {
          p_date_from?: string
          p_date_to?: string
          p_limit?: number
          p_org_id: string
          p_search: string
        }
        Returns: {
          bill_id: string
        }[]
      }
      search_sale_items_by_ids: {
        Args: { p_sale_ids: string[]; p_search: string }
        Returns: {
          sale_id: string
        }[]
      }
      search_sales_header_ids: {
        Args: {
          p_date_from?: string
          p_date_to?: string
          p_limit?: number
          p_org_id: string
          p_sale_types: string[]
          p_search: string
          p_with_salesman?: boolean
        }
        Returns: {
          sale_id: string
        }[]
      }
      seed_organization_whatsapp_settings: {
        Args: { p_organization_id: string }
        Returns: undefined
      }
      send_shop_chat_message: {
        Args: {
          p_body: string
          p_from_organization_id: string
          p_reply_to_id?: string
          p_to_organization_id: string
        }
        Returns: {
          body: string
          created_at: string
          from_organization_id: string
          id: string
          read_at: string | null
          reply_to_id: string | null
          sender_name: string | null
          sender_user_id: string | null
          to_organization_id: string
        }
        SetofOptions: {
          from: "*"
          to: "shop_chat_messages"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      send_team_chat_message: {
        Args: {
          p_body: string
          p_organization_id: string
          p_recipient_user_id: string
          p_reply_to_id?: string
        }
        Returns: {
          body: string
          created_at: string
          id: string
          organization_id: string
          read_at: string | null
          recipient_user_id: string
          reply_to_id: string | null
          sender_name: string | null
          sender_user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "team_chat_messages"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      set_barcode_letter_series: {
        Args: { p_organization_id: string; p_prefix: string; p_start?: number }
        Returns: Json
      }
      set_org_group_barcodes: {
        Args: {
          p_fill_gaps?: boolean
          p_next?: number
          p_organization_id: string
          p_share: boolean
        }
        Returns: Json
      }
      set_org_group_products: {
        Args: { p_organization_id: string; p_share: boolean }
        Returns: Json
      }
      set_org_group_stock: {
        Args: { p_organization_id: string; p_share: boolean }
        Returns: Json
      }
      set_org_group_whatsapp: {
        Args: { p_organization_id: string; p_share: boolean }
        Returns: Json
      }
      set_product_color_photo: {
        Args: {
          p_color: string
          p_image_url: string
          p_org_id: string
          p_product_ids: string[]
        }
        Returns: {
          unused_url: string
        }[]
      }
      set_purchase_line_batches: {
        Args: { p_bill_id: string; p_lines: Json; p_organization_id: string }
        Returns: Json
      }
      set_shop_chat_link: {
        Args: {
          p_enabled: boolean
          p_organization_id: string
          p_other_organization_id: string
        }
        Returns: undefined
      }
      set_whatsapp_send_provider: {
        Args: { p_organization_id: string; p_send_provider: string }
        Returns: undefined
      }
      settle_stock_session: {
        Args: {
          p_note?: string
          p_organization_id: string
          p_session_id: string
        }
        Returns: Json
      }
      shop_chat_is_linked: {
        Args: { p_org1: string; p_org2: string }
        Returns: boolean
      }
      snapshot_accounting_invariants: {
        Args: { p_date?: string }
        Returns: Json
      }
      soft_delete_delivery_challan: {
        Args: { p_challan_id: string; p_user_id: string }
        Returns: undefined
      }
      soft_delete_orphaned_products: {
        Args: { p_organization_id: string; p_product_ids: string[] }
        Returns: Json
      }
      soft_delete_purchase_bill: {
        Args: { p_bill_id: string; p_user_id: string }
        Returns: Json
      }
      soft_delete_purchase_return: {
        Args: { p_return_id: string; p_user_id: string }
        Returns: undefined
      }
      soft_delete_quotation: {
        Args: { p_quotation_id: string; p_user_id: string }
        Returns: undefined
      }
      soft_delete_sale: {
        Args: { p_sale_id: string; p_user_id: string }
        Returns: Json
      }
      soft_delete_sale_order: {
        Args: { p_order_id: string; p_user_id: string }
        Returns: undefined
      }
      soft_delete_sale_return: {
        Args: { p_return_id: string; p_user_id: string }
        Returns: undefined
      }
      soft_delete_voucher: {
        Args: { p_user_id: string; p_voucher_id: string }
        Returns: undefined
      }
      spin_for_sale: { Args: { p_sale_id: string }; Returns: Json }
      storefront_public_lookup_rate_ok: {
        Args: {
          p_fallback: string
          p_kind: string
          p_max: number
          p_org: string
        }
        Returns: boolean
      }
      submit_public_storefront_enquiry: {
        Args: {
          p_customer_name: string
          p_customer_phone: string
          p_message?: string
          p_product_id?: string
          p_slug: string
        }
        Returns: Json
      }
      submit_public_storefront_order: {
        Args: {
          p_customer_name: string
          p_customer_phone: string
          p_lines: Json
          p_message: string
          p_product_id: string
          p_slug: string
        }
        Returns: Json
      }
      submit_public_storefront_order_online: {
        Args: {
          p_customer_name: string
          p_customer_phone: string
          p_lines: Json
          p_message: string
          p_product_id: string
          p_shopper: Json
          p_slug: string
        }
        Returns: Json
      }
      submit_public_storefront_order_v2: {
        Args: {
          p_customer_name: string
          p_customer_phone: string
          p_lines: Json
          p_message: string
          p_product_id: string
          p_shopper: Json
          p_slug: string
        }
        Returns: Json
      }
      sync_customer_points_for_sale: {
        Args: {
          p_customer_id: string
          p_earned: number
          p_organization_id: string
          p_reason?: string
          p_redeemed: number
          p_sale_id: string
          p_step?: string
        }
        Returns: Json
      }
      sync_daily_salesman_incentive_days: {
        Args: { p_end_date: string; p_org_id: string; p_start_date: string }
        Returns: {
          computed_at: string
          employee_id: string
          employee_name: string
          id: string
          incentive_amount: number
          incentive_date: string
          is_eligible: boolean
          is_locked: boolean
          total_net_amount: number
          total_qty: number
        }[]
      }
      text_names_bill_number: {
        Args: { p_number: string; p_text: string }
        Returns: boolean
      }
      update_purchase_line_numbers: {
        Args: { p_bill_id: string; p_ids: string[]; p_line_numbers: number[] }
        Returns: undefined
      }
      update_purchase_return_items: {
        Args: { p_items: Json; p_return_id: string }
        Returns: Json
      }
      upsert_wappconnect_instance_secret: {
        Args: { p_instance_id: string; p_organization_id: string }
        Returns: undefined
      }
      user_belongs_to_org: {
        Args: { org_id: string; user_id: string }
        Returns: boolean
      }
      variant_is_service: { Args: { p_variant_id: string }; Returns: boolean }
      voucher_text_belongs_to_sale: {
        Args: {
          p_description: string
          p_reference_id: string
          p_sale_id: string
          p_sale_number: string
        }
        Returns: boolean
      }
      website_order_reserved_qty: {
        Args: { p_org: string; p_variant: string }
        Returns: number
      }
      whatsapp_health_viewer: {
        Args: { p_organization_id: string }
        Returns: boolean
      }
      whatsapp_session_member_orgs: {
        Args: { p_organization_id: string }
        Returns: string[]
      }
      whatsapp_session_org: {
        Args: { p_organization_id: string }
        Returns: string
      }
      write_off_expired_lot: {
        Args: {
          p_bill_id: string
          p_notes?: string
          p_organization_id: string
          p_quantity?: number
          p_variant_id: string
        }
        Returns: Json
      }
      zero_unscanned_stock_settlement: {
        Args: {
          p_confirm_token?: string
          p_exclude_variant_ids?: string[]
          p_expected_count?: number
          p_note?: string
          p_organization_id: string
          p_session_id: string
        }
        Returns: Json
      }
    }
    Enums: {
      app_role: "admin" | "manager" | "user" | "platform_admin"
      subscription_tier: "free" | "basic" | "professional" | "enterprise"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "manager", "user", "platform_admin"],
      subscription_tier: ["free", "basic", "professional", "enterprise"],
    },
  },
} as const
