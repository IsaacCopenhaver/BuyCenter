import { Model, DataTypes } from 'sequelize'
import sequelize from '../db/database.js'

class BuyTransaction extends Model {}

BuyTransaction.init(
    {
        id: {
            type: DataTypes.INTEGER,
            autoIncrement: true,
            primaryKey: true
        },

        customerId: {
            type: DataTypes.INTEGER,
            allowNull: false
        },

        totalPrice: {
            type: DataTypes.DECIMAL(10, 2),
            allowNull: false,
        },

        // totalPrice is the negotiated total. It is paid out as a bank
        // transfer, store credit, or both, and the two amounts add up to it
        // (a CHECK constraint enforces that). The figures come from the
        // client and are stored as submitted.
        bankTransferAmount: {
            type: DataTypes.DECIMAL(10, 2),
            allowNull: false,
        },

        // The part of totalPrice paid as store credit, before the bonus.
        storeCreditAmount: {
            type: DataTypes.DECIMAL(10, 2),
            allowNull: false,
        },

        // What the customer actually receives: totalPrice plus the store-credit
        // bonus, which applies to storeCreditAmount only. Calculated by the
        // client and stored as submitted, so a later change to the bonus rate
        // can't rewrite an old transaction.
        payoutAmount: {
            type: DataTypes.DECIMAL(10, 2),
            allowNull: false,
        },

        completedAt: {
            type: DataTypes.DATE,
            allowNull: false,
        },

        completedById: {
            type: DataTypes.INTEGER,
            allowNull: false,
        },

        cartId: {
            type: DataTypes.INTEGER,
            allowNull: false,
            unique: true,
        },
    },
    {
        sequelize,
        modelName: 'BuyTransaction',
        tableName: 'transactions',
    },
)

export default BuyTransaction
